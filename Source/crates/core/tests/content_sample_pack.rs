//! Checks an imported sample pack when `SHRAPWILL_SAMPLE_PACK` names one:
//! every motion resolves or explains itself, and a transparent element from the
//! pack exports over a solid background with its transparency intact.
mod support;
use cutline_core::{
    content_pack::{self, ContentPack},
    render,
};
use support::{clip, is_red, layered, Fixture, SIZE};

#[test]
fn imported_sample_pack_motions_and_elements_work() {
    let Some(root) = std::env::var_os("SHRAPWILL_SAMPLE_PACK") else {
        eprintln!("SHRAPWILL_SAMPLE_PACK is not set; skipping the sample pack check.");
        return;
    };
    let pack = content_pack::install(ContentPack::open(root).unwrap());
    let catalog = render::pack_motion_catalog();
    assert!(!catalog.is_empty(), "the sample pack has motions");
    for motion in &catalog {
        match &motion.unavailable {
            Some(reason) => assert!(
                motion.titles && !reason.is_empty(),
                "{}: {reason}",
                motion.id
            ),
            None => assert!(
                motion.curves.values().all(|points| points.len() >= 2),
                "{} has sampled curves",
                motion.id
            ),
        }
    }

    let media = pack.manifest("media").expect("media manifest");
    let element = media["entries"]
        .as_array()
        .unwrap()
        .iter()
        .find(|e| e["role"] == "element" && e["hasAlpha"] == true)
        .expect("a transparent element");
    let file = pack
        .blob_path(
            element["file"]["sha256"].as_str().unwrap(),
            element["file"]["ext"].as_str().unwrap(),
        )
        .expect("verified element blob");
    let f = Fixture::new("sample-pack");
    let background = f.probe(&f.background());
    let overlay = f.probe(&file);
    let project = layered(
        (background.clone(), clip(&background.id, 90)),
        (overlay.clone(), clip(&overlay.id, 90)),
    );
    let frame = &f.export_frames(&project, "element", &[1.5])[0];
    let pixels = (SIZE * SIZE) as usize;
    let (rgb, _) = frame.as_chunks::<3>();
    let red = rgb.iter().filter(|p| is_red(**p)).count();
    assert!(
        red > pixels / 10,
        "background shows through: {red} red pixels"
    );
    assert!(red < pixels, "the element is visible");
}
