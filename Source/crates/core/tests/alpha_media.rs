//! Transparent WebM elements (VP8 and VP9 with alpha) stay transparent in export.
mod support;
use cutline_core::media;
use std::path::PathBuf;
use support::{clip, is_red, layered, pixel, Fixture};

/// Left half opaque white, right half fully transparent.
fn element(f: &Fixture, codec: &str) -> PathBuf {
    let path = f.dir.join(format!("element-{codec}.webm"));
    f.run(
        &[
            "-v", "error", "-y", "-f", "lavfi", "-i",
            "color=c=white:s=64x64:r=25:d=2,format=yuva420p,geq=lum='lum(X,Y)':cb='cb(X,Y)':cr='cr(X,Y)':a='if(lt(X,32),255,0)'",
            "-c:v", codec, "-pix_fmt", "yuva420p", "-auto-alt-ref", "0", "-b:v", "1M",
        ],
        &path,
    );
    path
}

#[test]
fn transparent_webm_elements_keep_alpha_over_a_background() {
    let f = Fixture::new("alpha-test");
    let background = f.probe(&f.background());
    for (codec, decoder) in [("libvpx", "libvpx"), ("libvpx-vp9", "libvpx-vp9")] {
        let element = element(&f, codec);
        assert_eq!(media::webm::alpha_decoder(&element), Some(decoder));
        let overlay = f.probe(&element);
        let project = layered(
            (background.clone(), clip(&background.id, 30)),
            (overlay.clone(), clip(&overlay.id, 30)),
        );
        let frame = &f.export_frames(&project, codec, &[0.5])[0];
        let [r, g, b] = pixel(frame, 12, 32);
        assert!(
            r > 220 && g > 220 && b > 220,
            "{codec} opaque half: {r},{g},{b}"
        );
        let right = pixel(frame, 52, 32);
        assert!(is_red(right), "{codec} transparent half: {right:?}");
    }
}

#[test]
fn attached_effect_range_and_strength_are_applied_before_compositing() {
    let f = Fixture::new("effect-range");
    let background = f.probe(&f.background());
    let overlay = f.probe(&element(&f, "libvpx-vp9"));
    let mut top = clip(&overlay.id, 30);
    top.props.original_effect = "fx_flip_20335148".into();
    top.props.effect_strength = 0.;
    top.props.effect_range = Some([6, 24]);
    top.props.keyframes = Some(Box::new(
        serde_json::from_value(serde_json::json!({
            "effectStrength": [{"at":0.2,"value":0},{"at":0.6,"value":1}]
        }))
        .unwrap(),
    ));
    let project = layered(
        (background.clone(), clip(&background.id, 30)),
        (overlay, top),
    );
    assert_ranged_flip(&f, &project, "original");
    let mut masked = project.clone();
    masked.tracks[0].clips[0].props.effect_mask=Some(serde_json::from_value(serde_json::json!({"shape":"rectangle","x":0.5,"y":0.25,"width":1.0,"height":0.5,"invert":false})).unwrap());
    let frame = &f.export_frames(&masked, "masked", &[0.7])[0];
    assert!(pixel(frame, 42, 12)[1] > 220);
    assert!(is_red(pixel(frame, 42, 52)));
    let mut scalar = project;
    let props = &mut scalar.tracks[0].clips[0].props;
    props.original_effect.clear();
    props.mirror = 1.;
    assert_ranged_flip(&f, &scalar, "mirror");
}

fn assert_ranged_flip(f: &Fixture, project: &cutline_core::Project, name: &str) {
    let frames = f.export_frames(project, name, &[0.1, 0.4, 0.7, 0.9]);
    let right: Vec<_> = frames.iter().map(|f| pixel(f, 42, 32)).collect();
    assert!(
        is_red(right[0]) && is_red(right[3]),
        "outside range: {right:?}"
    );
    assert!(
        right[1][1] > 30 && right[1][1] < 200,
        "half strength: {right:?}"
    );
    assert!(
        right[2][1] > 220 && is_red(pixel(&frames[2], 12, 32)),
        "full strength: {right:?}"
    );
}

#[test]
fn plain_shake_keeps_one_monochrome_edge_at_partial_strength() {
    let f = Fixture::new("shake-edge");
    let path = f.dir.join("edge.png");
    f.run(
        &[
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "color=black:s=64x64,drawbox=x=32:y=0:w=32:h=64:color=white:t=fill",
            "-frames:v",
            "1",
        ],
        &path,
    );
    let asset = f.probe(&path);
    let mut project = cutline_core::Project {
        width: 64,
        height: 64,
        ..Default::default()
    };
    let mut c = clip(&asset.id, 30);
    c.props.original_effect = "fx_sideways_1_d91f3192".into();
    c.props.effect_strength = 0.6;
    project.tracks[0].clips.push(c);
    project.assets.push(asset);
    let mut moved = false;
    for frame in f.export_frames(&project, "shake", &[0.1, 0.3, 0.5]) {
        let row: Vec<_> = (0..64).map(|x| pixel(&frame, x, 32)).collect();
        assert!(row
            .iter()
            .all(|[r, g, b]| r.abs_diff(*g) < 8 && r.abs_diff(*b) < 8));
        assert!(row.iter().filter(|p| (20..235).contains(&p[0])).count() <= 2);
        let edges: Vec<_> = row
            .windows(2)
            .enumerate()
            .filter(|(_, p)| p[0][0] < 128 && p[1][0] >= 128)
            .collect();
        assert_eq!(edges.len(), 1);
        moved |= edges[0].0.abs_diff(31) > 1;
    }
    assert!(moved);
}

#[test]
fn disabling_edge_fill_moves_the_asset_across_its_original_bounds() {
    let f = Fixture::new("shake-outline");
    let background = f.probe(&f.background());
    let path = f.dir.join("white.png");
    f.run(
        &[
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "color=white:s=64x64",
            "-frames:v",
            "1",
        ],
        &path,
    );
    let asset = f.probe(&path);
    let mut top = clip(&asset.id, 30);
    top.props.scale = 0.5;
    top.props.original_effect = "fx_sideways_1_d91f3192".into();
    let mut project = layered((background.clone(), clip(&background.id, 30)), (asset, top));
    let times = [0.1, 0.3, 0.5];
    let bounds = |frame: &[u8]| {
        let white: Vec<_> = (0..64).filter(|&x| pixel(frame, x, 32)[1] > 180).collect();
        assert!(
            (30..=34).contains(&white.len()),
            "visible width {}",
            white.len()
        );
        assert!(is_red(pixel(frame, 0, 0)));
        (white[0], *white.last().unwrap())
    };
    let fixed = f.export_frames(&project, "filled", &times);
    assert!(fixed.iter().all(|frame| bounds(frame) == (16, 47)));
    project.tracks[0].clips[0].props.transparent_effect_edges = true;
    let moving = f.export_frames(&project, "transparent", &times);
    assert!(moving.iter().any(|frame| bounds(frame) != (16, 47)));
    let p = &mut project.tracks[0].clips[0].props;
    p.original_effect.clear();
    p.shake = 0.09;
    p.effect_direction = cutline_core::EffectDirection::Both;
    let scalar = f.export_frames(&project, "scalar", &[0.1, 0.6]);
    let (a, b) = (bounds(&scalar[0]).0, bounds(&scalar[1]).0);
    assert!((a < 16 && b > 16) || (b < 16 && a > 16));
}

#[test]
#[ignore = "requires the Slight Wobble content pack"]
fn wobble_export_alternates_and_repeats_the_positioned_element() {
    use cutline_core::content_pack::{install, resolve_root, ContentPack};
    install(ContentPack::open(resolve_root(None).0).unwrap());
    let kind = std::env::var("SHRAPWILL_WOBBLE_KIND").expect("the pack's Slight Wobble identifier");
    let f = Fixture::new("wobble-cycle");
    let background = f.probe(&f.background());
    let asset = f.probe(&element(&f, "libvpx-vp9"));
    let mut top = clip(&asset.id, 60);
    top.props.original_effect = kind;
    top.props.scale = 0.75;
    top.props.transparent_effect_edges = true;
    top.props.effect_loop = true;
    top.props.effect_direction = cutline_core::model::EffectDirection::Both;
    let project = layered((background.clone(), clip(&background.id, 60)), (asset, top));
    let frames = f.export_frames(&project, "cycle", &[0.2, 0.7, 1.2]);
    let edge = |frame: &[u8], y| {
        (0..64)
            .rev()
            .find(|&x| pixel(frame, x, y)[1] > 160)
            .unwrap() as i32
    };
    let tilt: Vec<_> = frames
        .iter()
        .map(|frame| edge(frame, 15) - edge(frame, 48))
        .collect();
    assert!(tilt[0] * tilt[1] < 0, "opposing inclinations: {tilt:?}");
    assert!(
        (tilt[0] - tilt[2]).abs() <= 1,
        "repeated inclination: {tilt:?}"
    );
}

#[test]
fn arbitrary_pack_motion_uses_transparent_edges_and_alternates() {
    use cutline_core::content_pack::{install, ContentPack};
    let f = Fixture::new("generic-motion");
    let manifests = f.dir.join("manifests");
    std::fs::create_dir_all(&manifests).unwrap();
    let copy = "vec4 FUNCNAME(vec2 tc){return INPUT(tc);}";
    let shift = "vec4 FUNCNAME(vec2 tc){return INPUT(tc+vec2(.15*sin(3.14159*u_global_time/u_total_time),0.));}";
    let entry = serde_json::json!({"kind":"probe_motion","status":"shader","family":"effect","sceneInputs":1,"body":copy,"passes":[{"inputs":[0],"body":shift},{"inputs":[-1],"body":copy}]});
    std::fs::write(
        manifests.join("effects.json"),
        serde_json::json!({"version":1,"entries":[entry]}).to_string(),
    )
    .unwrap();
    install(ContentPack::open(&f.dir).unwrap());
    let background = f.probe(&f.background());
    let asset = f.probe(&element(&f, "libvpx-vp9"));
    let mut top = clip(&asset.id, 60);
    top.props.scale = 0.5;
    top.props.original_effect = "probe_motion".into();
    top.props.transparent_effect_edges = true;
    top.props.effect_loop = true;
    top.props.effect_direction = cutline_core::EffectDirection::Both;
    let project = layered((background.clone(), clip(&background.id, 60)), (asset, top));
    let frames = f.export_frames(&project, "opposite", &[0.2, 0.7, 1.2]);
    let start: Vec<_> = frames
        .iter()
        .map(|frame| (0..64).find(|&x| pixel(frame, x, 32)[1] > 180).unwrap())
        .collect();
    assert!(
        start[0] < 12 && start[1] > 20 && start[0] == start[2],
        "exported positions: {start:?}"
    );
}
