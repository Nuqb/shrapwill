use super::*;

fn sticker(e: &mut Editor, kind: &str) -> String {
    let a = MediaAsset {
        id: id(),
        path: format!("sticker-{kind}.webm"),
        name: "Sticker".into(),
        kind: kind.into(),
        duration: 2.,
        width: 800,
        height: 800,
        has_audio: false,
        preview_path: None,
        thumbnail_path: None,
        waveform: Default::default(),
        missing: false,
        alpha_codec: Some("vp8".into()),
        analysis: Default::default(),
    };
    let media = a.id.clone();
    e.project.assets.push(a);
    media
}

#[test]
fn automatic_stickers_share_a_top_lane_in_one_undo_step() {
    let mut e = fixture();
    let media = sticker(&mut e, "video");
    let tracks = e.project.tracks.len();
    for _ in 0..2 {
        e.apply(Edit::AddSticker {
            media_id: media.clone(),
            track_id: String::new(),
            start: 0,
        })
        .unwrap();
    }
    assert_eq!(e.project.tracks.len(), tracks + 1);
    let lane = &e.project.tracks[0];
    assert!(lane.name.starts_with("Stickers"));
    assert_eq!(
        lane.clips.iter().map(|c| c.start).collect::<Vec<_>>(),
        vec![0, 60]
    );
    e.undo();
    e.undo();
    assert_eq!(e.project.tracks.len(), tracks);
}

#[test]
fn sticker_drop_honors_explicit_lane_and_rejects_audio() {
    let mut e = fixture();
    let media = sticker(&mut e, "video");
    let main = e.project.tracks[0].id.clone();
    e.apply(Edit::AddSticker {
        media_id: media,
        track_id: main.clone(),
        start: 400,
    })
    .unwrap();
    assert!(e.project.tracks[0].clips.iter().any(|c| c.start == 400));
    let audio = sticker(&mut e, "audio");
    assert!(e
        .apply(Edit::AddSticker {
            media_id: audio,
            track_id: String::new(),
            start: 0,
        })
        .is_err());
}
