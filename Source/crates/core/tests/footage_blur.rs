mod support;
use cutline_core::{render, Project};
use support::{clip, pixel, Fixture};

#[test]
fn footage_window_follows_its_direction_on_a_stationary_clip() {
    let f = Fixture::new("footage-blur");
    let path = f.dir.join("cut.mkv");
    f.run(
        &[
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "nullsrc=s=64x64:r=30:d=1,geq=lum='if(lt(N,15),16,235)':cb=128:cr=128",
            "-c:v",
            "ffv1",
        ],
        &path,
    );
    let a = f.probe(&path);
    let mut p = Project {
        width: 64,
        height: 64,
        ..Default::default()
    };
    let mut c = clip(&a.id, 24);
    c.source_in = 0.1;
    c.props.video.footage_blur_enabled = true;
    c.props.video.blur_range = 40;
    c.props.video.blur_intensity = 100;
    p.assets.push(a);
    p.tracks[0].clips.push(c);
    for (direction, lo, hi) in [
        ("forward", 245, 255),
        ("centered", 115, 170),
        ("backward", 15, 65),
    ] {
        p.tracks[0].clips[0].props.video.blur_direction = direction.into();
        let plan = render::plan(&p, false).unwrap();
        let rc = &plan.clips[0];
        let preview =
            render::footage_blur::prepare(rc, &p, &f.ffmpeg, &f.dir, true, &f.cancel).unwrap();
        let sample = pixel(&f.frame(&preview, 0.4), 32, 32)[0];
        assert!((lo..=hi).contains(&sample), "preview {direction}: {sample}");
        let frame = &f.export_frames(&p, direction, &[0.4])[0];
        let sample = pixel(frame, 32, 32)[0];
        assert!((lo..=hi).contains(&sample), "export {direction}: {sample}");
    }
}
