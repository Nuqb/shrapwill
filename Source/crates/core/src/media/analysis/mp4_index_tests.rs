use super::*;

fn mp4_box(kind: &[u8; 4], body: &[u8]) -> Vec<u8> {
    let mut out = ((body.len() + 8) as u32).to_be_bytes().to_vec();
    out.extend_from_slice(kind);
    out.extend_from_slice(body);
    out
}
fn full_box(kind: &[u8; 4], body: &[u8]) -> Vec<u8> {
    mp4_box(kind, &[&[0u8; 4][..], body].concat())
}
fn words(values: &[u32]) -> Vec<u8> {
    values.iter().flat_map(|v| v.to_be_bytes()).collect()
}

const SPS: &[u8] = &[0x67, 0x64, 0x00, 0x28];
const PPS: &[u8] = &[0x68, 0xee, 0x3c];

/// Six 30 fps samples in two chunks; samples 1 and 4 are keyframes.
fn sample_file(dir: &Path) -> (std::path::PathBuf, Vec<u8>) {
    let samples: Vec<Vec<u8>> = (0..6u8)
        .map(|i| [&[0, 0, 0, 2][..], &[0x65, i]].concat())
        .collect();
    let mdat_body: Vec<u8> = samples.concat();
    let ftyp = mp4_box(b"ftyp", b"isomiso2");
    let mdat_offset = (ftyp.len() + 8) as u32;
    let mut avcc = vec![1, 0x64, 0, 0x28, 0xff, 0xe1];
    avcc.extend_from_slice(&(SPS.len() as u16).to_be_bytes());
    avcc.extend_from_slice(SPS);
    avcc.push(1);
    avcc.extend_from_slice(&(PPS.len() as u16).to_be_bytes());
    avcc.extend_from_slice(PPS);
    let entry = mp4_box(b"avc1", &[vec![0; 78], mp4_box(b"avcC", &avcc)].concat());
    let stbl = mp4_box(
        b"stbl",
        &[
            full_box(b"stsd", &[words(&[1]), entry].concat()),
            full_box(b"stts", &words(&[1, 6, 1000])),
            full_box(b"stss", &words(&[2, 1, 4])),
            full_box(b"stsc", &words(&[1, 1, 3, 1])),
            full_box(b"stsz", &words(&[0, 6, 6, 6, 6, 6, 6, 6])),
            full_box(b"stco", &words(&[2, mdat_offset, mdat_offset + 18])),
        ]
        .concat(),
    );
    let mdhd = full_box(b"mdhd", &words(&[0, 0, 30000, 6000, 0]));
    let hdlr = full_box(
        b"hdlr",
        &[words(&[0]), b"vide".to_vec(), vec![0; 13]].concat(),
    );
    let mdia = mp4_box(b"mdia", &[mdhd, hdlr, mp4_box(b"minf", &stbl)].concat());
    let moov = mp4_box(b"moov", &mp4_box(b"trak", &mdia));
    let file = [ftyp, mp4_box(b"mdat", &mdat_body), moov].concat();
    let path = dir.join("index.mp4");
    std::fs::write(&path, &file).unwrap();
    (path, samples[3].clone())
}

fn temporary_dir(name: &str) -> std::path::PathBuf {
    let dir =
        std::env::temp_dir().join(format!("shrapwill-mp4-index-{name}-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

#[test]
fn finds_keyframe_positions_times_and_parameter_sets() {
    let dir = temporary_dir("read");
    let (path, fourth) = sample_file(&dir);
    let index = read(&path).expect("index");
    assert_eq!(index.codec, Codec::H264);
    assert_eq!(index.nal_length, 4);
    assert_eq!(index.parameter_sets, vec![SPS.to_vec(), PPS.to_vec()]);
    assert_eq!(index.keyframes.len(), 2);
    assert_eq!(index.keyframes[0].time, 0.);
    assert!((index.keyframes[1].time - 0.1).abs() < 1e-9);
    let key = index.keyframes[1];
    let bytes = std::fs::read(&path).unwrap();
    assert_eq!(
        &bytes[key.offset as usize..][..key.size as usize],
        &fourth[..]
    );
    assert_eq!(index.at(0.05), index.keyframes[0]);
    assert_eq!(index.at(0.5), index.keyframes[1]);
    assert_eq!(index.at(-1.), index.keyframes[0]);
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn converts_samples_to_standalone_annex_b() {
    let dir = temporary_dir("annexb");
    let (path, fourth) = sample_file(&dir);
    let index = read(&path).unwrap();
    let start = [0u8, 0, 0, 1];
    let expected = [&start[..], SPS, &start, PPS, &start, &fourth[4..]].concat();
    assert_eq!(index.annex_b(&fourth).unwrap(), expected);
    assert!(index.annex_b(&[0, 0, 0, 9, 1]).is_none());
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn rejects_files_without_a_plain_movie_index() {
    let dir = temporary_dir("reject");
    let fragmented = dir.join("fragment.mp4");
    std::fs::write(
        &fragmented,
        [mp4_box(b"ftyp", b"iso6"), mp4_box(b"moof", &[])].concat(),
    )
    .unwrap();
    assert!(read(&fragmented).is_none());
    let truncated = dir.join("truncated.mp4");
    std::fs::write(&truncated, [0, 0, 0, 40, b'm', b'o', b'o', b'v']).unwrap();
    assert!(read(&truncated).is_none());
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn reports_audio_chunk_spacing_beside_the_video_index() {
    let dir = temporary_dir("audio");
    let (path, _) = sample_file(&dir);
    assert_eq!(read_movie(&path).unwrap().audio_chunk_spacing, None);
    let stbl = mp4_box(b"stbl", &full_box(b"stco", &words(&[3, 100, 400, 700])));
    let hdlr = full_box(
        b"hdlr",
        &[words(&[0]), b"soun".to_vec(), vec![0; 13]].concat(),
    );
    let mdia = mp4_box(b"mdia", &[hdlr, mp4_box(b"minf", &stbl)].concat());
    let moov = mp4_box(b"moov", &mp4_box(b"trak", &mdia));
    let audio = dir.join("audio.m4a");
    std::fs::write(&audio, [mp4_box(b"ftyp", b"M4A isom"), moov].concat()).unwrap();
    let movie = read_movie(&audio).unwrap();
    assert_eq!(movie.audio_chunk_spacing, Some(300));
    assert!(movie.video.is_none());
    std::fs::remove_dir_all(dir).unwrap();
}
