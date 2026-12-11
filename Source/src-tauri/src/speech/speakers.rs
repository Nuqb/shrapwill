//! Groups the voices heard across the whole timeline into speakers.
//!
//! Speaker analysis runs on one window of audio at a time, and its speaker numbers only
//! hold within that window. It also tends to split one person into several. So each
//! window's speakers are kept apart until the end, then grouped by voice samples taken
//! from every turn in the timeline.
//!
//! Samples are compared after removing what they all share. In game captures and calls,
//! everyone comes through the same mix, mic and compression; removing that common part
//! leaves mostly the difference between voices.

use super::{
    analysis::{normalize, similarity, Line},
    timing::Turn,
    transcribe::PIECE_SPEAKERS,
};
use std::collections::{BTreeMap, HashMap};

/// A voice sample from one turn of one window.
pub(super) struct Sample {
    /// Position of the turn in the window's turn list.
    pub turn: usize,
    /// Where the sample starts, in seconds from the start of the window's audio.
    pub start: f64,
    pub seconds: f64,
    pub vector: Vec<f32>,
}

/// A turn heard in some window: its window speaker, and its voice sample when it has one.
struct Voice {
    group: usize,
    sample: Option<(Vec<f32>, f64)>,
    /// Whether a transcription service said who this is. Its window speaker is then
    /// believed over the turn's own short voice sample.
    labelled: bool,
}

/// One request to a service that tells speakers apart: its speakers are different people.
type Request = (usize, usize);

#[derive(Default)]
pub(super) struct Speakers {
    /// Every turn heard, in the order the windows were analysed.
    turns: Vec<Voice>,
    /// For each window speaker across all windows, the service request that told it apart
    /// from the others, when one did.
    groups: Vec<Option<Request>>,
    /// How many windows have been added.
    windows: usize,
    /// The person each turn belongs to, once the speakers are grouped.
    people: Vec<Option<usize>>,
    /// The voice of each speaker in the finished captions.
    pub vectors: Vec<Option<Vec<f32>>>,
}

/// Samples shorter than this are too unreliable to shape the speakers, so they only
/// vote for the speaker they are clearly closest to.
const RELIABLE_SECONDS: f64 = 1.;
/// Groups whose voices are at least this alike after removing the shared sound are joined.
const SAME_VOICE: f64 = -0.05;
/// A short sample must be at least this much closer to one speaker than to the next.
const CLEAR_MARGIN: f64 = 0.1;
/// A speaker heard for less than this, and for under 3% of the speech, is joined to the
/// closest voice. Brief sounds are more often noise than another person.
const MIN_SPEAKER_SECONDS: f64 = 6.;
/// Clustering cost grows with the cube of this; further samples are only assigned.
const MAX_CLUSTERED: usize = 600;

impl Speakers {
    /// Gives each of the window's turns a number of its own and keeps its sample.
    pub fn add_window(&mut self, turns: &mut [Turn], samples: Vec<Sample>) {
        self.add(turns, samples, false);
    }

    /// Adds a window whose speakers were told apart by a transcription service.
    pub fn add_labelled_window(&mut self, turns: &mut [Turn], samples: Vec<Sample>) {
        self.add(turns, samples, true);
    }

    fn add(&mut self, turns: &mut [Turn], samples: Vec<Sample>, labelled: bool) {
        let first = self.turns.len();
        let window = self.windows;
        self.windows += 1;
        let mut ids = BTreeMap::new();
        for turn in turns.iter_mut() {
            let group = *ids.entry(turn.speaker).or_insert_with(|| {
                let request = (window, turn.speaker / PIECE_SPEAKERS);
                self.groups.push(labelled.then_some(request));
                self.groups.len() - 1
            });
            turn.speaker = self.turns.len();
            self.turns.push(Voice {
                group,
                sample: None,
                labelled,
            });
        }
        for sample in samples
            .into_iter()
            .filter(|sample| sample.turn < turns.len())
        {
            self.turns[first + sample.turn].sample = Some((sample.vector, sample.seconds));
        }
    }

    /// Groups the turns into people. `count` is the number of people speaking, when the
    /// user knows it.
    pub fn finish(&mut self, count: Option<usize>) {
        self.people = label_turns(&self.turns, &self.groups, count);
    }

    /// The person a turn belongs to, when its voice could be told.
    pub fn person(&self, turn: usize) -> Option<usize> {
        self.people.get(turn).copied().flatten()
    }

    /// Numbers the speakers in the order they first speak in the caption lines, and works
    /// out the voice of each.
    pub fn number(&mut self, lines: &mut [Line]) {
        let mut order = HashMap::new();
        for line in lines.iter_mut() {
            line.speaker = line.speaker.map(|person| {
                let next = order.len();
                *order.entry(person).or_insert(next)
            });
        }
        let mut voices: Vec<Vec<(&[f32], f64)>> = vec![Vec::new(); order.len()];
        for (turn, person) in self.turns.iter().zip(&self.people) {
            let speaker = person.and_then(|person| order.get(&person));
            if let (Some(&speaker), Some((vector, seconds))) = (speaker, &turn.sample) {
                voices[speaker].push((vector.as_slice(), *seconds));
            }
        }
        self.vectors = voices
            .into_iter()
            .map(|samples| mean(samples.into_iter()))
            .collect();
    }
}

/// The person of each turn. A turn with a clear voice sample of its own goes to the voice
/// it is closest to; the others go where most of their window speaker's speech went, since
/// the analysis of one window sometimes takes two people for one. A service's speakers are
/// believed as they are: its turns always go with their window speaker.
fn label_turns(
    turns: &[Voice],
    groups: &[Option<Request>],
    count: Option<usize>,
) -> Vec<Option<usize>> {
    let samples: Vec<_> = turns
        .iter()
        .enumerate()
        .filter_map(|(turn, voice)| {
            let (vector, seconds) = voice.sample.as_ref()?;
            Some((turn, vector.as_slice(), *seconds))
        })
        .collect();
    // Every sample counts equally here, so a few long turns do not define the shared sound.
    let Some(shared) = average(samples.iter().map(|(_, vector, _)| (*vector, 1.))) else {
        return vec![None; turns.len()];
    };
    let distinct: Vec<_> = samples
        .iter()
        .map(|(_, vector, _)| without(vector, &shared))
        .collect();
    let target = Target {
        count,
        least: most_together(groups),
    };
    let centres = voice_centres(&samples, &distinct, target);
    let mut votes = vec![BTreeMap::<usize, f64>::new(); groups.len()];
    let mut own = vec![None; turns.len()];
    for (index, &(turn, _, seconds)) in samples.iter().enumerate() {
        if let Some(cluster) = closest(&centres, &distinct[index], seconds) {
            *votes[turns[turn].group].entry(cluster).or_default() += seconds;
        }
        if seconds >= RELIABLE_SECONDS && !turns[turn].labelled {
            own[turn] = closest(&centres, &distinct[index], 0.);
        }
    }
    let voted = settle(votes, groups, centres.len());
    turns
        .iter()
        .zip(own)
        .map(|(voice, own)| own.or(voted[voice.group]))
        .collect()
}

/// The cluster most of a window speaker's sampled speech went to.
fn most_voted(votes: &BTreeMap<usize, f64>) -> Option<usize> {
    let best = votes.iter().max_by(|a, b| a.1.total_cmp(b.1));
    best.map(|(cluster, _)| *cluster)
}

/// The most speakers any one service request told apart: at least that many people speak.
fn most_together(groups: &[Option<Request>]) -> usize {
    let mut sizes = BTreeMap::<Request, usize>::new();
    for request in groups.iter().flatten() {
        *sizes.entry(*request).or_default() += 1;
    }
    sizes.into_values().max().unwrap_or(1)
}

/// The cluster of each window speaker. Speakers a service told apart in one request are
/// different people, so they never share a cluster while another is free.
fn settle(
    votes: Vec<BTreeMap<usize, f64>>,
    groups: &[Option<Request>],
    clusters: usize,
) -> Vec<Option<usize>> {
    let mut voted: Vec<_> = votes.iter().map(most_voted).collect();
    let mut together = BTreeMap::<Request, Vec<usize>>::new();
    for (group, request) in groups.iter().enumerate() {
        if let Some(request) = request {
            together.entry(*request).or_default().push(group);
        }
    }
    for groups in together.values().filter(|groups| groups.len() > 1) {
        keep_apart(groups, &votes, clusters, &mut voted);
    }
    voted
}

/// Gives each of these window speakers a cluster of its own, strongest votes first. One
/// left without a vote takes the last free cluster, since it is nobody else.
fn keep_apart(
    groups: &[usize],
    votes: &[BTreeMap<usize, f64>],
    clusters: usize,
    voted: &mut [Option<usize>],
) {
    let mut wanted: Vec<(f64, usize, usize)> = groups
        .iter()
        .flat_map(|&group| {
            votes[group]
                .iter()
                .map(move |(cluster, s)| (*s, group, *cluster))
        })
        .collect();
    wanted.sort_by(|a, b| b.0.total_cmp(&a.0));
    let mut placed = BTreeMap::new();
    let mut taken = Vec::new();
    for (_, group, cluster) in wanted {
        if !placed.contains_key(&group) && !taken.contains(&cluster) {
            placed.insert(group, cluster);
            taken.push(cluster);
        }
    }
    for &group in groups {
        let free: Vec<_> = (0..clusters).filter(|c| !taken.contains(c)).collect();
        match (placed.get(&group), free.as_slice()) {
            (Some(&cluster), _) => voted[group] = Some(cluster),
            (None, [only]) => {
                voted[group] = Some(*only);
                taken.push(*only);
            }
            (None, _) => {}
        }
    }
}

/// How many people to look for: the number the user gave, or else at least as many as a
/// service told apart at once.
#[derive(Clone, Copy)]
struct Target {
    count: Option<usize>,
    least: usize,
}

/// The distinct voice at the centre of each cluster of reliable samples.
fn voice_centres(
    samples: &[(usize, &[f32], f64)],
    distinct: &[Vec<f32>],
    target: Target,
) -> Vec<Vec<f32>> {
    let mut reliable: Vec<_> = (0..samples.len())
        .filter(|&index| samples[index].2 >= RELIABLE_SECONDS)
        .collect();
    reliable.sort_by(|&a, &b| samples[b].2.total_cmp(&samples[a].2));
    reliable.truncate(MAX_CLUSTERED);
    let points: Vec<_> = reliable
        .iter()
        .map(|&index| Point {
            distinct: &distinct[index],
            seconds: samples[index].2,
        })
        .collect();
    centres(&cluster(&points, target), &points)
}

struct Point<'a> {
    distinct: &'a [f32],
    seconds: f64,
}

/// Average-linkage clustering. Joins the most alike clusters until they are no longer
/// the same voice, or, with a known number of people, until that many remain.
fn cluster(points: &[Point], target: Target) -> Vec<Vec<usize>> {
    let count = target.count;
    let mut clusters: Vec<Vec<usize>> = (0..points.len()).map(|index| vec![index]).collect();
    let mut links: Vec<Vec<f64>> = (0..points.len())
        .map(|a| {
            let pair = |b: usize| similarity(points[a].distinct, points[b].distinct) as f64;
            (0..points.len()).map(pair).collect()
        })
        .collect();
    let mut alive: Vec<usize> = (0..points.len()).collect();
    let fewest = count.unwrap_or(target.least).max(1);
    while alive.len() > fewest {
        let Some((a, b)) = most_alike(&alive, &links) else {
            break;
        };
        if count.is_none() && links[a][b] < SAME_VOICE {
            break;
        }
        join(&mut clusters, &mut links, &mut alive, a, b);
    }
    if count.is_none() {
        absorb_small(&mut clusters, &mut links, &mut alive, (points, fewest));
    }
    alive
        .into_iter()
        .map(|index| std::mem::take(&mut clusters[index]))
        .collect()
}

fn most_alike(alive: &[usize], links: &[Vec<f64>]) -> Option<(usize, usize)> {
    let mut best: Option<(f64, usize, usize)> = None;
    for (position, &a) in alive.iter().enumerate() {
        for &b in &alive[position + 1..] {
            let score = links[a][b];
            if best.is_none_or(|(top, _, _)| score > top) {
                best = Some((score, a, b));
            }
        }
    }
    best.map(|(_, a, b)| (a, b))
}

/// Joins cluster `b` into `a`, updating average links to every other cluster.
fn join(
    clusters: &mut [Vec<usize>],
    links: &mut [Vec<f64>],
    alive: &mut Vec<usize>,
    a: usize,
    b: usize,
) {
    let (size_a, size_b) = (clusters[a].len() as f64, clusters[b].len() as f64);
    let total = size_a + size_b;
    for &other in alive.iter().filter(|&&other| other != a && other != b) {
        let (from_a, from_b) = (links[a][other], links[b][other]);
        let joined = (from_a * size_a + from_b * size_b) / total;
        links[a][other] = joined;
        links[other][a] = joined;
    }
    let moved = std::mem::take(&mut clusters[b]);
    clusters[a].extend(moved);
    alive.retain(|&index| index != b);
}

/// Joins speakers heard only briefly into the closest voice, smallest first.
fn absorb_small(
    clusters: &mut [Vec<usize>],
    links: &mut [Vec<f64>],
    alive: &mut Vec<usize>,
    (points, fewest): (&[Point], usize),
) {
    let seconds = |cluster: &[usize]| cluster.iter().map(|&i| points[i].seconds).sum::<f64>();
    let total: f64 = points.iter().map(|point| point.seconds).sum();
    let limit = MIN_SPEAKER_SECONDS.min(total * 0.03);
    while alive.len() > fewest {
        let smallest = alive
            .iter()
            .copied()
            .min_by(|&a, &b| seconds(&clusters[a]).total_cmp(&seconds(&clusters[b])));
        let Some(small) = smallest.filter(|&small| seconds(&clusters[small]) < limit) else {
            break;
        };
        let nearest = alive
            .iter()
            .copied()
            .filter(|&other| other != small)
            .max_by(|&a, &b| links[small][a].total_cmp(&links[small][b]));
        let Some(nearest) = nearest else {
            break;
        };
        join(clusters, links, alive, nearest, small);
    }
}

/// The average distinct voice of each cluster.
fn centres(clusters: &[Vec<usize>], points: &[Point]) -> Vec<Vec<f32>> {
    clusters
        .iter()
        .filter_map(|cluster| {
            mean(
                cluster
                    .iter()
                    .map(|&i| (points[i].distinct, points[i].seconds)),
            )
        })
        .collect()
}

/// The cluster a sample belongs to. Short samples must be clearly closer to one.
fn closest(centres: &[Vec<f32>], vector: &[f32], seconds: f64) -> Option<usize> {
    let mut scores: Vec<_> = centres
        .iter()
        .enumerate()
        .map(|(index, centre)| (index, similarity(centre, vector) as f64))
        .collect();
    scores.sort_by(|a, b| b.1.total_cmp(&a.1));
    let (best, score) = *scores.first()?;
    let margin = scores
        .get(1)
        .map_or(f64::INFINITY, |second| score - second.1);
    (seconds >= RELIABLE_SECONDS || margin >= CLEAR_MARGIN).then_some(best)
}

/// The duration-weighted average direction of some voice samples.
fn mean<'a>(samples: impl Iterator<Item = (&'a [f32], f64)>) -> Option<Vec<f32>> {
    normalize(average(samples)?)
}

/// The weighted average of some voice samples.
fn average<'a>(samples: impl Iterator<Item = (&'a [f32], f64)>) -> Option<Vec<f32>> {
    let mut sum: Vec<f32> = Vec::new();
    let mut weight = 0.;
    for (vector, seconds) in samples {
        if sum.is_empty() {
            sum = vec![0.; vector.len()];
        }
        if vector.len() != sum.len() {
            continue;
        }
        for (total, value) in sum.iter_mut().zip(vector) {
            *total += value * seconds as f32;
        }
        weight += seconds as f32;
    }
    (weight > 0.).then(|| sum.into_iter().map(|total| total / weight).collect())
}

/// A sample with the sound shared by every sample removed.
fn without(vector: &[f32], shared: &[f32]) -> Vec<f32> {
    let difference = vector.iter().zip(shared).map(|(a, b)| a - b).collect();
    normalize(difference).unwrap_or_else(|| vector.to_vec())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A voice: a shared "room" direction plus a direction of its own, with a little noise.
    fn voice(own: usize, noise: usize) -> Vec<f32> {
        let mut vector = vec![0.; 16];
        vector[0] = 3.;
        vector[own] = 1.;
        vector[8 + noise % 8] = 0.3;
        normalize(vector).unwrap()
    }

    fn turns(speakers: &[usize]) -> Vec<Turn> {
        speakers
            .iter()
            .enumerate()
            .map(|(index, &speaker)| Turn {
                start: index as f64,
                end: index as f64 + 1.,
                speaker,
            })
            .collect()
    }

    fn sample(turn: usize, own: usize) -> Sample {
        Sample {
            turn,
            start: 0.,
            seconds: 3.,
            vector: voice(own, turn),
        }
    }

    /// One caption line for each turn, said by the person the turn was given.
    fn lines(speakers: &Speakers, turns: &[Turn]) -> Vec<Line> {
        turns
            .iter()
            .map(|turn| Line {
                start: 0,
                end: 1,
                speaker: speakers.person(turn.speaker),
                text: String::new(),
            })
            .collect()
    }

    #[test]
    fn two_people_split_into_many_window_speakers_become_two() {
        let mut speakers = Speakers::default();
        let mut heard = Vec::new();
        // Each window's analysis gives the same two people several numbers.
        for _ in 0..4 {
            let mut window_turns = turns(&[0, 3, 5, 7]);
            speakers.add_window(
                &mut window_turns,
                vec![sample(0, 1), sample(1, 2), sample(2, 1), sample(3, 2)],
            );
            heard.extend(window_turns);
        }
        speakers.finish(None);
        let mut lines = lines(&speakers, &heard);
        speakers.number(&mut lines);
        let found: Vec<_> = lines.iter().map(|line| line.speaker.unwrap()).collect();
        assert_eq!(speakers.vectors.len(), 2);
        assert!(found.chunks(4).all(|window| window == [0, 1, 0, 1]));
    }

    #[test]
    fn a_known_number_of_people_is_respected() {
        let mut speakers = Speakers::default();
        let mut window_turns = turns(&[0, 1, 2]);
        speakers.add_window(
            &mut window_turns,
            vec![sample(0, 1), sample(1, 2), sample(2, 3)],
        );
        speakers.finish(Some(2));
        let mut lines = lines(&speakers, &window_turns);
        speakers.number(&mut lines);
        assert_eq!(speakers.vectors.len(), 2);
    }

    #[test]
    fn a_window_speaker_without_samples_stays_unassigned() {
        let mut speakers = Speakers::default();
        let mut window_turns = turns(&[0, 1]);
        speakers.add_window(&mut window_turns, vec![sample(0, 1)]);
        speakers.finish(None);
        let lines = lines(&speakers, &window_turns);
        assert_eq!((lines[0].speaker, lines[1].speaker), (Some(0), None));
    }

    #[test]
    fn a_turn_follows_its_own_voice_when_its_window_took_two_people_for_one() {
        let mut speakers = Speakers::default();
        let mut apart = turns(&[0, 1, 0, 1]);
        speakers.add_window(
            &mut apart,
            vec![sample(0, 1), sample(1, 2), sample(2, 1), sample(3, 2)],
        );
        // This window heard one speaker, though the last turn is the other person.
        let mut merged = turns(&[0, 0, 0, 0]);
        speakers.add_window(
            &mut merged,
            vec![sample(0, 1), sample(1, 1), sample(2, 1), sample(3, 2)],
        );
        speakers.finish(Some(2));
        let person = |turn: &Turn| speakers.person(turn.speaker);
        assert_eq!(person(&merged[0]), person(&apart[0]));
        assert_eq!(person(&merged[3]), person(&apart[1]));
        assert_ne!(person(&merged[3]), person(&merged[0]));
    }

    #[test]
    fn a_turn_without_a_sample_takes_its_window_speaker() {
        let mut speakers = Speakers::default();
        let mut window_turns = turns(&[0, 1, 0]);
        speakers.add_window(&mut window_turns, vec![sample(0, 1), sample(1, 2)]);
        speakers.finish(Some(2));
        let person = |turn: &Turn| speakers.person(turn.speaker);
        assert!(person(&window_turns[2]).is_some());
        assert_eq!(person(&window_turns[2]), person(&window_turns[0]));
    }

    #[test]
    fn speakers_a_service_told_apart_stay_apart_and_keep_their_turns() {
        let mut speakers = Speakers::default();
        let mut first = turns(&[0, 1, 0, 1]);
        speakers.add_labelled_window(
            &mut first,
            vec![sample(0, 1), sample(1, 2), sample(2, 1), sample(3, 2)],
        );
        // In the next request the second person has no usable sample, and one of the first
        // person's turns sounds like the second: the service's word is taken for both.
        let mut second = turns(&[5, 9, 5]);
        speakers.add_labelled_window(&mut second, vec![sample(0, 1), sample(2, 2)]);
        speakers.finish(None);
        let person = |turn: &Turn| speakers.person(turn.speaker);
        assert_eq!(person(&second[0]), person(&first[0]));
        assert_eq!(person(&second[2]), person(&first[0]));
        assert_eq!(person(&second[1]), person(&first[1]));
        assert_ne!(person(&first[0]), person(&first[1]));
    }

    #[test]
    fn a_short_unclear_sample_does_not_vote() {
        let centres = vec![vec![1., 0.], vec![0., 1.]];
        let between = normalize(vec![1., 1.]).unwrap();
        assert_eq!(closest(&centres, &between, 0.5), None);
        assert_eq!(closest(&centres, &between, 2.), Some(0));
        assert_eq!(closest(&centres, &[0.2, 0.98], 0.5), Some(1));
    }
}
