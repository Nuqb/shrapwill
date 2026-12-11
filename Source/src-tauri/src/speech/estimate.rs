//! Word times for services that return text without timings.
//!
//! The text of one short piece of audio is spread over the speech found in it, giving each
//! word a share of the speaking time in proportion to its length. Pieces are kept short for
//! these services, so the estimate stays close to when each word was said.

use super::{timing::Word, transcribe::is_unspaced_script};

/// Spreads `text` over the speech ranges (in seconds from the start of the piece).
pub(super) fn spread(text: &str, speech: &[(f64, f64)]) -> Vec<Word> {
    let words = split(text);
    let total: f64 = speech.iter().map(|(start, end)| end - start).sum();
    if words.is_empty() || total <= 0. {
        return Vec::new();
    }
    // Each word also gets a share for the short gap after it.
    let weight = |word: &str| word.trim().chars().count() as f64 + 1.;
    let all: f64 = words.iter().map(|word| weight(word)).sum();
    let mut spoken = 0.;
    words
        .into_iter()
        .map(|text| {
            let start = position(speech, spoken, false);
            spoken += weight(&text) / all * total;
            let end = position(speech, spoken, true);
            Word { start, end, text }
        })
        .collect()
}

/// Splits text into words with their leading spaces, like the other providers return them.
/// Chinese and Japanese characters are words of their own.
fn split(text: &str) -> Vec<String> {
    let mut words = Vec::new();
    for part in text.split_whitespace() {
        if part.chars().any(is_unspaced_script) {
            let mut pending = String::new();
            for character in part.chars() {
                pending.push(character);
                if is_unspaced_script(character) {
                    words.push(std::mem::take(&mut pending));
                } else if !character.is_alphanumeric() {
                    // Punctuation stays with the character before it.
                    if let Some(last) = words.last_mut().filter(|_| pending.chars().count() == 1) {
                        last.push(character);
                        pending.clear();
                    }
                }
            }
            if !pending.is_empty() {
                words.push(pending);
            }
        } else {
            words.push(format!(" {part}"));
        }
    }
    words
}

/// The time at which `seconds` of speech have passed. A start that lands exactly on the end
/// of a range moves to the start of the next one, so no word begins in a pause.
fn position(speech: &[(f64, f64)], mut seconds: f64, ending: bool) -> f64 {
    for (index, &(start, end)) in speech.iter().enumerate() {
        let length = end - start;
        let last = index + 1 == speech.len();
        if seconds < length || (ending && seconds <= length + 1e-9) || last {
            return (start + seconds).min(end);
        }
        seconds -= length;
    }
    0.
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn words_share_the_speech_and_skip_pauses() {
        // Two equal words over two one-second ranges separated by a long pause.
        let words = spread("abc def", &[(0., 1.), (5., 6.)]);
        assert_eq!(words.len(), 2);
        assert_eq!((words[0].start, words[0].end), (0., 1.));
        assert_eq!((words[1].start, words[1].end), (5., 6.));
        assert_eq!(words[1].text, " def");
    }

    #[test]
    fn longer_words_get_more_time() {
        let words = spread("a abcdefg", &[(0., 10.)]);
        assert!(words[1].end - words[1].start > 3. * (words[0].end - words[0].start));
        assert!((words[1].end - 10.).abs() < 1e-9);
    }

    #[test]
    fn chinese_characters_are_separate_words_and_keep_their_punctuation() {
        let words: Vec<_> = spread("你好。世界", &[(0., 2.)])
            .into_iter()
            .map(|word| word.text)
            .collect();
        assert_eq!(words, ["你", "好。", "世", "界"]);
    }

    #[test]
    fn nothing_is_returned_without_text_or_speech() {
        assert!(spread("  ", &[(0., 1.)]).is_empty());
        assert!(spread("hello", &[]).is_empty());
    }
}
