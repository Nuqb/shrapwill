//! Word times for services that return text only, taken from the local model.
//!
//! The local Whisper model hears the same audio and times each word it recognises. The
//! service's words are matched to those words in order, allowing for words either one missed
//! or heard differently, and take their times. Words without a match are placed between their
//! matched neighbours. When nothing matches, the estimated times are kept.

use super::timing::Word;

const MATCH: i32 = 2;
const CLOSE: i32 = 1;
const DIFFERENT: i32 = -1;
const SKIP: i32 = -1;
/// The shortest time given to a word placed between matched neighbours.
const SHORTEST_WORD: f64 = 0.12;

/// Gives `text` (with estimated times) the times of the matching words in `heard`.
pub(super) fn align(mut text: Vec<Word>, heard: &[Word]) -> Vec<Word> {
    let pairs = pair(&text, heard);
    if !pairs
        .iter()
        .any(|pair| pair.is_some_and(|(_, close)| close))
    {
        return text;
    }
    for (word, pair) in text.iter_mut().zip(&pairs) {
        if let Some((index, _)) = pair {
            word.start = heard[*index].start;
            word.end = heard[*index].end;
        }
    }
    place_unmatched(&mut text, &pairs);
    text
}

/// For each text word, the heard word in the same place and whether they are alike.
fn pair(text: &[Word], heard: &[Word]) -> Vec<Option<(usize, bool)>> {
    let a: Vec<_> = text.iter().map(|word| key(&word.text)).collect();
    let b: Vec<_> = heard.iter().map(|word| key(&word.text)).collect();
    let (n, m) = (a.len(), b.len());
    // Best score for the first i text words against the first j heard words.
    let mut best = vec![vec![0; m + 1]; n + 1];
    for i in 0..=n {
        for j in 0..=m {
            best[i][j] = match (i, j) {
                (0, _) | (_, 0) => SKIP * (i + j) as i32,
                _ => (best[i - 1][j - 1] + score(&a[i - 1], &b[j - 1]))
                    .max(best[i - 1][j] + SKIP)
                    .max(best[i][j - 1] + SKIP),
            };
        }
    }
    let mut pairs = vec![None; n];
    let (mut i, mut j) = (n, m);
    while i > 0 && j > 0 {
        let here = score(&a[i - 1], &b[j - 1]);
        let diagonal = best[i][j] == best[i - 1][j - 1] + here;
        // Between equally good choices, a different word pairs with the earlier text word,
        // so a missed word is placed after it rather than squeezed before it.
        if diagonal && here > 0 {
            pairs[i - 1] = Some((j - 1, true));
            i -= 1;
            j -= 1;
        } else if best[i][j] == best[i - 1][j] + SKIP {
            i -= 1;
        } else if diagonal {
            pairs[i - 1] = Some((j - 1, false));
            i -= 1;
            j -= 1;
        } else {
            j -= 1;
        }
    }
    pairs
}

fn key(text: &str) -> String {
    text.chars()
        .filter(|c| c.is_alphanumeric())
        .flat_map(char::to_lowercase)
        .collect()
}

fn score(a: &str, b: &str) -> i32 {
    if a.is_empty() || b.is_empty() {
        return DIFFERENT;
    }
    if a == b {
        return MATCH;
    }
    let longest = a.chars().count().max(b.chars().count());
    if distance(a, b) * 3 <= longest {
        CLOSE
    } else {
        DIFFERENT
    }
}

/// Edit distance in characters.
fn distance(a: &str, b: &str) -> usize {
    let b: Vec<char> = b.chars().collect();
    let mut row: Vec<usize> = (0..=b.len()).collect();
    for (i, x) in a.chars().enumerate() {
        let mut diagonal = row[0];
        row[0] = i + 1;
        for (j, y) in b.iter().enumerate() {
            let next = (diagonal + usize::from(x != *y))
                .min(row[j] + 1)
                .min(row[j + 1] + 1);
            diagonal = row[j + 1];
            row[j + 1] = next;
        }
    }
    row[b.len()]
}

/// Spreads each run of unmatched words between the matched words around it.
fn place_unmatched(text: &mut [Word], pairs: &[Option<(usize, bool)>]) {
    let mut index = 0;
    while index < text.len() {
        if pairs[index].is_some() {
            index += 1;
            continue;
        }
        let first = index;
        while index < text.len() && pairs[index].is_none() {
            index += 1;
        }
        let run = first..index;
        let count = run.len() as f64;
        let before = first.checked_sub(1).map(|i| text[i].end);
        let after = text.get(index).map(|word| word.start);
        let (from, to) = match (before, after) {
            (Some(from), Some(to)) => (from, to.max(from + SHORTEST_WORD * count)),
            (Some(from), None) => (from, from + estimated(&text[run.clone()])),
            (None, Some(to)) => (to - estimated(&text[run.clone()]), to),
            (None, None) => continue,
        };
        let weight = |word: &Word| word.text.trim().chars().count() as f64 + 1.;
        let total: f64 = text[run.clone()].iter().map(weight).sum();
        let mut at = from.max(0.);
        for word in &mut text[run] {
            let length = weight(word) / total * (to - from);
            word.start = at;
            word.end = at + length;
            at += length;
        }
    }
}

/// How long the words took by their estimated times, at least a short time each.
fn estimated(words: &[Word]) -> f64 {
    let spoken: f64 = words.iter().map(|word| word.end - word.start).sum();
    spoken.max(SHORTEST_WORD * words.len() as f64)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn word(start: f64, end: f64, text: &str) -> Word {
        Word {
            start,
            end,
            text: text.into(),
        }
    }

    fn times(words: &[Word]) -> Vec<(f64, f64)> {
        words.iter().map(|word| (word.start, word.end)).collect()
    }

    #[test]
    fn matching_words_take_the_heard_times_and_keep_the_service_text() {
        let text = vec![word(0., 1., " Hello,"), word(1., 2., " there!")];
        let heard = [word(3.2, 3.5, " hello"), word(3.6, 4.0, " there")];
        let aligned = align(text, &heard);
        assert_eq!(times(&aligned), [(3.2, 3.5), (3.6, 4.0)]);
        assert_eq!(aligned[0].text, " Hello,");
    }

    #[test]
    fn words_heard_differently_or_missed_are_placed_between_their_neighbours() {
        // The local model misheard "gonna" and missed "really".
        let text = vec![
            word(0., 1., " I'm"),
            word(1., 2., " gonna"),
            word(2., 3., " really"),
            word(3., 4., " win"),
        ];
        let heard = [
            word(5.0, 5.2, " I'm"),
            word(5.2, 5.5, " going"),
            word(6.0, 6.3, " win"),
        ];
        let aligned = align(text, &heard);
        assert_eq!(times(&aligned)[..2], [(5.0, 5.2), (5.2, 5.5)]);
        assert!((aligned[2].start - 5.5).abs() < 1e-9 && (aligned[2].end - 6.0).abs() < 1e-9);
        assert_eq!(times(&aligned)[3], (6.0, 6.3));
    }

    #[test]
    fn extra_heard_words_are_skipped() {
        let text = vec![word(0., 1., " go"), word(1., 2., " now")];
        let heard = [
            word(1.0, 1.2, " uh"),
            word(1.3, 1.5, " go"),
            word(1.6, 1.8, " um"),
            word(1.9, 2.2, " now"),
        ];
        assert_eq!(times(&align(text, &heard)), [(1.3, 1.5), (1.9, 2.2)]);
    }

    #[test]
    fn estimates_stay_when_nothing_matches() {
        let text = vec![word(0., 1., " alpha"), word(1., 2., " bravo")];
        let heard = [word(4., 5., " xyz")];
        assert_eq!(times(&align(text.clone(), &heard)), times(&text));
        assert_eq!(times(&align(text.clone(), &[])), times(&text));
    }

    #[test]
    fn unmatched_words_at_the_edges_keep_their_estimated_length() {
        let text = vec![word(0., 0.4, " yo"), word(0.4, 1., " ready")];
        let heard = [word(2., 2.5, " ready")];
        let aligned = align(text, &heard);
        assert!((aligned[0].end - 2.).abs() < 1e-9 && (aligned[0].start - 1.6).abs() < 1e-9);
    }
}
