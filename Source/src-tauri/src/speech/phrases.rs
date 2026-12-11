//! Groups timed words into captions that follow the sentences spoken.
//!
//! Words are first split into sentences, at pauses and at sentence punctuation. Each
//! sentence is given to whoever said most of it, then cut into balanced captions when it is
//! too long for one. A caption never holds the end of one sentence and the start of the
//! next; only whole short sentences may share a caption.

use super::timing::Word;
use std::ops::Range;

/// A pause at least this long always starts a new caption.
const PAUSE: f64 = 0.6;
/// Longest caption, in characters and seconds.
const MAX_CHARACTERS: usize = 42;
const MAX_SECONDS: f64 = 6.;
/// Whole short sentences this close together may share a caption.
const JOIN_GAP: f64 = 0.4;
/// A sentence only changes speaker partway when each speaker holds this many words, or
/// speaks for this long. Briefer changes are mistakes in where the speech turns begin.
const CLEAR_WORDS: usize = 3;
const CLEAR_SECONDS: f64 = 0.7;
/// How much closer to even a break may be, in characters, to be preferred over one at a
/// comma or a short pause.
const COMMA_BONUS: f64 = 6.;
const GAP_BONUS: f64 = 4.;
const BREATH: f64 = 0.25;
/// The cost of leaving one word alone in a caption.
const LONE_WORD: f64 = 6.;
/// The cost of ending a caption on a short word such as "a", "to" or "and", which
/// belongs with the words after it.
const SHORT_ENDING: f64 = 4.;
const SHORT_WORD: usize = 3;

/// A timed word and who said it, when that is known.
pub(super) struct Spoken {
    pub word: Word,
    pub speaker: Option<usize>,
}

pub(super) struct Caption {
    pub start: f64,
    pub end: f64,
    pub speaker: Option<usize>,
    /// The words as they were heard; the first keeps its leading space.
    pub text: String,
    /// Whether this is a whole sentence, which may share a caption with another.
    whole: bool,
}

/// Captions for words in the order they were spoken.
pub(super) fn captions(words: Vec<Spoken>) -> Vec<Caption> {
    let mut captions: Vec<Caption> = Vec::new();
    for mut sentence in sentences(words) {
        settle_speakers(&mut sentence);
        let spans = spans(&sentence);
        let single = spans.len() == 1;
        for span in spans {
            let words = &sentence[span];
            let parts = parts(words);
            let whole = single && parts.len() == 1;
            for part in parts {
                add(&mut captions, caption(&words[part], whole));
            }
        }
    }
    captions
}

fn caption(words: &[Spoken], whole: bool) -> Caption {
    Caption {
        start: words[0].word.start,
        end: words
            .iter()
            .map(|spoken| spoken.word.end)
            .fold(0., f64::max),
        speaker: words[0].speaker,
        text: words
            .iter()
            .map(|spoken| spoken.word.text.as_str())
            .collect(),
        whole,
    }
}

/// Adds a caption, joining it to the one before when both are whole short sentences.
fn add(captions: &mut Vec<Caption>, next: Caption) {
    let joins = |last: &&mut Caption| {
        last.whole
            && next.whole
            && last.speaker == next.speaker
            && next.start - last.end < JOIN_GAP
            && next.end - last.start <= MAX_SECONDS
            && letters(&last.text) + 1 + letters(&next.text) <= MAX_CHARACTERS
    };
    if let Some(last) = captions.last_mut().filter(joins) {
        last.end = last.end.max(next.end);
        if !next.text.starts_with(char::is_whitespace) && !unspaced(&last.text, &next.text) {
            last.text.push(' ');
        }
        last.text.push_str(&next.text);
        return;
    }
    captions.push(next);
}

/// Whether two texts join without a space, as Chinese and Japanese do.
fn unspaced(before: &str, after: &str) -> bool {
    let wide = |character: char| character as u32 >= 0x3000;
    before.chars().last().is_some_and(wide) && after.chars().next().is_some_and(wide)
}

fn letters(text: &str) -> usize {
    text.trim().chars().count()
}

fn sentences(words: Vec<Spoken>) -> Vec<Vec<Spoken>> {
    let mut sentences: Vec<Vec<Spoken>> = Vec::new();
    for spoken in words {
        let open = sentences.last_mut().filter(|sentence| {
            let last = &sentence[sentence.len() - 1].word;
            let paused = spoken.word.start - last.end >= PAUSE;
            !paused && !(ends_sentence(&last.text) && !starts_lowercase(&spoken.word.text))
        });
        match open {
            Some(sentence) => sentence.push(spoken),
            None => sentences.push(vec![spoken]),
        }
    }
    sentences
}

/// Titles and initials end with a full stop without ending the sentence.
const TITLES: [&str; 10] = [
    "mr", "mrs", "ms", "dr", "prof", "sr", "jr", "st", "mt", "vs",
];

fn ends_sentence(word: &str) -> bool {
    let word = word
        .trim()
        .trim_end_matches(['"', '\'', '”', '’', ')', ']', '»']);
    if word.ends_with(['?', '!', '。', '？', '！']) {
        return true;
    }
    let Some(stem) = word.strip_suffix('.') else {
        return false;
    };
    let initial = stem.chars().count() == 1 && stem.chars().all(char::is_uppercase);
    !initial && !TITLES.contains(&stem.to_lowercase().as_str())
}

fn starts_lowercase(word: &str) -> bool {
    word.chars()
        .find(|character| character.is_alphabetic())
        .is_some_and(char::is_lowercase)
}

/// Gives every word of a sentence a speaker, and removes speaker changes too brief to be
/// real: people rarely take over partway through a sentence without a pause.
fn settle_speakers(sentence: &mut [Spoken]) {
    fill_unknown(sentence);
    loop {
        let spans = spans(sentence);
        let Some(weak) = weakest(sentence, &spans) else {
            return;
        };
        let seconds = |span: &Range<usize>| duration(&sentence[span.clone()]);
        let before = weak.checked_sub(1).map(|index| &spans[index]);
        let after = spans.get(weak + 1);
        let into = match (before, after) {
            (Some(before), Some(after)) if seconds(after) > seconds(before) => after,
            (Some(before), _) => before,
            (None, Some(after)) => after,
            (None, None) => return,
        };
        let speaker = sentence[into.start].speaker;
        for spoken in &mut sentence[spans[weak].clone()] {
            spoken.speaker = speaker;
        }
    }
}

/// Words whose speaker is unknown take the speaker of the word before, or else after.
fn fill_unknown(sentence: &mut [Spoken]) {
    let mut known = sentence.iter().find_map(|spoken| spoken.speaker);
    for spoken in sentence.iter_mut() {
        match spoken.speaker {
            Some(speaker) => known = Some(speaker),
            None => spoken.speaker = known,
        }
    }
}

/// Stretches of the sentence said by one speaker.
fn spans(sentence: &[Spoken]) -> Vec<Range<usize>> {
    let mut spans: Vec<Range<usize>> = Vec::new();
    for (index, spoken) in sentence.iter().enumerate() {
        match spans.last_mut() {
            Some(span) if sentence[span.start].speaker == spoken.speaker => span.end = index + 1,
            _ => spans.push(index..index + 1),
        }
    }
    spans
}

/// The briefest stretch that is too short to be a real change of speaker.
fn weakest(sentence: &[Spoken], spans: &[Range<usize>]) -> Option<usize> {
    if spans.len() < 2 {
        return None;
    }
    let seconds = |index: &usize| duration(&sentence[spans[*index].clone()]);
    (0..spans.len())
        .filter(|index| spans[*index].len() < CLEAR_WORDS && seconds(index) < CLEAR_SECONDS)
        .min_by(|a, b| seconds(a).total_cmp(&seconds(b)))
}

fn duration(words: &[Spoken]) -> f64 {
    match (words.first(), words.last()) {
        (Some(first), Some(last)) => last.word.end - first.word.start,
        _ => 0.,
    }
}

/// Cuts words into the fewest captions that fit, as even in length as the text allows.
fn parts(words: &[Spoken]) -> Vec<Range<usize>> {
    let sizes = Sizes::of(words);
    let fewest = sizes.total().div_ceil(MAX_CHARACTERS).max(1);
    for count in fewest..words.len() {
        let parts = sizes.balanced(count);
        if parts.iter().all(|part| fits(&words[part.clone()])) {
            return parts;
        }
    }
    (0..words.len()).map(|index| index..index + 1).collect()
}

fn fits(words: &[Spoken]) -> bool {
    let text: String = words
        .iter()
        .map(|spoken| spoken.word.text.as_str())
        .collect();
    letters(&text) <= MAX_CHARACTERS && duration(words) <= MAX_SECONDS
}

/// The running length of some words, and how good a place each gap is for a break.
struct Sizes {
    /// Characters up to and including each word.
    ends: Vec<usize>,
    /// What a break after each word earns: a comma or a short pause is a natural place.
    bonus: Vec<f64>,
}

/// What a break after `word` earns, or costs when negative.
fn break_bonus(word: &Word, next: Option<&Spoken>) -> f64 {
    let text = word.text.trim();
    if text.ends_with([',', ';', ':', '—', '–', '、', '，']) {
        return COMMA_BONUS;
    }
    let breath = next.is_some_and(|next| next.word.start - word.end >= BREATH);
    let short = text.chars().all(char::is_alphanumeric) && text.chars().count() <= SHORT_WORD;
    f64::from(u8::from(breath)) * GAP_BONUS - f64::from(u8::from(short && !breath)) * SHORT_ENDING
}

impl Sizes {
    fn of(words: &[Spoken]) -> Self {
        let mut total = 0;
        let ends = words
            .iter()
            .map(|spoken| {
                total += spoken.word.text.chars().count();
                total
            })
            .collect();
        let bonus = (0..words.len())
            .map(|index| break_bonus(&words[index].word, words.get(index + 1)))
            .collect();
        Self { ends, bonus }
    }

    fn total(&self) -> usize {
        self.ends.last().copied().unwrap_or(0)
    }

    /// `count` parts, each break placed near an even share of the text.
    fn balanced(&self, count: usize) -> Vec<Range<usize>> {
        let words = self.ends.len();
        let mut parts = Vec::with_capacity(count);
        let mut from = 0;
        for part in 1..count {
            let target = self.total() as f64 * part as f64 / count as f64;
            let last = words - (count - part);
            let cost = |cut: &usize| self.cost(from, *cut, target);
            let cut = (from + 1..=last)
                .min_by(|a, b| cost(a).total_cmp(&cost(b)))
                .unwrap_or(last);
            parts.push(from..cut);
            from = cut;
        }
        parts.push(from..words);
        parts
    }

    /// How poor a break before word `cut` is, for a part that began at `from`.
    fn cost(&self, from: usize, cut: usize, target: f64) -> f64 {
        let uneven = (self.ends[cut - 1] as f64 - target).abs();
        let lone = cut - from == 1 || self.ends.len() - cut == 1;
        uneven - self.bonus[cut - 1] + f64::from(u8::from(lone)) * LONE_WORD
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Words spoken one after another from `start`, each 0.3 seconds long.
    fn said(start: f64, speaker: usize, text: &str) -> Vec<Spoken> {
        text.split(' ')
            .enumerate()
            .map(|(index, word)| Spoken {
                word: Word {
                    start: start + index as f64 * 0.3,
                    end: start + index as f64 * 0.3 + 0.28,
                    text: format!(" {word}"),
                },
                speaker: Some(speaker),
            })
            .collect()
    }

    fn texts(captions: &[Caption]) -> Vec<&str> {
        captions.iter().map(|caption| caption.text.trim()).collect()
    }

    #[test]
    fn the_end_of_one_sentence_never_shares_a_caption_with_the_next() {
        let text = "I really think we should go over there right now. And then we can see.";
        let captions = captions(said(0., 0, text));
        let texts = texts(&captions);
        assert!(texts.iter().all(|text| text.chars().count() <= 42));
        assert_eq!(texts.last().copied(), Some("And then we can see."));
        // The long sentence is cut near its middle, not after 42 characters.
        assert_eq!(texts.len(), 3);
        assert!(texts[1].ends_with("now.") && texts[1].split(' ').count() > 2);
    }

    #[test]
    fn whole_short_sentences_share_a_caption() {
        let captions = captions(said(0., 0, "Yeah. I know. That was close."));
        assert_eq!(texts(&captions), ["Yeah. I know. That was close."]);
    }

    #[test]
    fn a_pause_or_a_change_of_speaker_starts_a_new_caption() {
        let mut words = said(0., 0, "Are you ready?");
        words.extend(said(1., 1, "Yes."));
        words.extend(said(3., 1, "Let's go"));
        let captions = captions(words);
        assert_eq!(texts(&captions), ["Are you ready?", "Yes.", "Let's go"]);
        assert_eq!(captions[1].speaker, Some(1));
    }

    #[test]
    fn a_long_sentence_breaks_at_a_comma_near_the_middle() {
        let text = "When we got to the old bridge, nobody else had arrived yet";
        let captions = captions(said(0., 0, text));
        assert_eq!(
            texts(&captions),
            [
                "When we got to the old bridge,",
                "nobody else had arrived yet"
            ]
        );
    }

    #[test]
    fn a_caption_does_not_end_on_a_short_word_that_belongs_with_the_next() {
        let captions = captions(said(
            0.,
            0,
            "Each speaker can have a different color and font.",
        ));
        assert_eq!(
            texts(&captions),
            ["Each speaker can have", "a different color and font."]
        );
    }

    #[test]
    fn a_stray_word_inside_a_sentence_keeps_the_sentence_speaker() {
        let mut words = said(0., 0, "I think that we should go.");
        words[2].speaker = Some(1);
        words[4].speaker = None;
        let captions = captions(words);
        assert_eq!(captions.len(), 1);
        assert_eq!(captions[0].speaker, Some(0));
    }

    #[test]
    fn two_speakers_who_each_say_several_words_split_the_sentence() {
        let mut words = said(0., 0, "so what did you");
        words.extend(said(1.2, 1, "nothing much really"));
        let captions = captions(words);
        assert_eq!(texts(&captions), ["so what did you", "nothing much really"]);
        assert_eq!(
            (captions[0].speaker, captions[1].speaker),
            (Some(0), Some(1))
        );
    }

    #[test]
    fn titles_and_initials_do_not_end_a_sentence() {
        assert!(!ends_sentence(" Dr.") && !ends_sentence(" J."));
        assert!(ends_sentence(" done.") && ends_sentence(" really?\""));
        let captions = captions(said(0., 0, "Ask Dr. Smith about it."));
        assert_eq!(texts(&captions), ["Ask Dr. Smith about it."]);
    }

    #[test]
    fn slow_speech_is_cut_by_time_as_well_as_length() {
        let words: Vec<_> = (0..8)
            .flat_map(|index| said(index as f64 * 1.5, 0, "go"))
            .map(|mut spoken| {
                spoken.word.end += 1.;
                spoken
            })
            .collect();
        let captions = captions(words);
        assert!(captions.len() > 1);
        assert!(captions.iter().all(|c| c.end - c.start <= MAX_SECONDS));
    }
}
