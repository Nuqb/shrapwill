mod support;
use cutline_core::{Project, PuppetMotion, PuppetPin, PuppetRig};
use support::{clip, pixel, Fixture};

#[test]
fn masked_head_rotates_rigidly_and_fills_the_vacated_silhouette() {
    let f = Fixture::new("cutout");
    let path = f.dir.join("head.png");
    f.run(&["-v","error","-f","lavfi","-i","color=black:s=64x64,drawbox=x=19:y=14:w=24:h=18:color=white:t=fill,drawbox=x=26:y=18:w=3:h=3:color=black:t=fill","-frames:v","1"],&path);
    let asset = f.probe(&path);
    let mut c = clip(&asset.id, 30);
    c.props.puppet=Some(Box::new(serde_json::from_value(serde_json::json!({
        "preset":"pose","period":1.0,"amount":1.0,"pins":[{"label":"Head","x":0.5,"y":0.35,"radius":0.4,"travel":1.0,"cycle":"nod",
        "cutout":{"angle":30.0,"pivot":[0.5,0.62],"points":[[0.296875,0.21875],[0.671875,0.21875],[0.671875,0.5],[0.296875,0.5]]}}]
    })).unwrap()));
    let mut project = Project {
        width: 64,
        height: 64,
        ..Default::default()
    };
    project.assets.push(asset);
    project.tracks[0].clips.push(c);
    project.validate().unwrap();
    let frames = f.export_frames(&project, "rigid-cutout", &[0., 0.5]);
    let bright = |frame: &[u8], x, y| pixel(frame, x, y)[0] > 160;
    assert!(
        bright(&frames[0], 20, 16) && !bright(&frames[1], 20, 16),
        "vacated silhouette must reveal dark background"
    );
    assert!(
        !bright(&frames[0], 46, 28) && bright(&frames[1], 46, 28),
        "the silhouette rotates into previously empty pixels"
    );
    assert!(
        !bright(&frames[1], 38, 20),
        "the eye rotates with the cutout"
    );
    let area = |f: &[u8]| {
        (0..64)
            .map(|y| (0..64).filter(|&x| bright(f, x, y)).count())
            .sum::<usize>()
    };
    assert!(area(&frames[0]).abs_diff(area(&frames[1])) < 25);
}

#[test]
fn nod_turns_two_features_together_and_translates_the_head() {
    let f = Fixture::new("nod");
    let path = f.dir.join("features.png");
    f.run(&["-v","error","-f","lavfi","-i",
        "color=black:s=64x64,drawbox=x=22:y=22:w=5:h=5:color=white:t=fill,drawbox=x=38:y=22:w=5:h=5:color=white:t=fill",
        "-frames:v","1"], &path);
    let asset = f.probe(&path);
    let mut c = clip(&asset.id, 30);
    let rig: PuppetRig = serde_json::from_value(serde_json::json!({
        "preset":"local","amount":1.0,"period":1.0,
        "pins":[{"x":0.5,"y":0.42,"radius":0.25,"travel":1.0,"label":"Head",
            "local":{"nod":true,"radius":[0.40,0.40],"offset":[0.0,0.06]}}]
    }))
    .unwrap();
    c.props.puppet = Some(Box::new(rig));
    let mut project = Project {
        width: 64,
        height: 64,
        ..Default::default()
    };
    project.assets.push(asset);
    project.tracks[0].clips.push(c);
    let frames = f.export_frames(&project, "rigid-nod", &[0., 0.5]);
    let centers = |frame: &[u8]| {
        let mut accum = [[0_f64; 3]; 2];
        for y in 0..64 {
            for x in 0..64 {
                let weight = f64::from(pixel(frame, x, y)[0].saturating_sub(32));
                let group = &mut accum[usize::from(x >= 29)];
                group[0] += weight * f64::from(x);
                group[1] += weight * f64::from(y);
                group[2] += weight;
            }
        }
        accum.map(|[x, y, w]| [x / w, y / w])
    };
    let [left, right] = centers(&frames[1]);
    let [a, b] = centers(&frames[0]);
    let distance = |p: [f64; 2], q: [f64; 2]| (p[0] - q[0]).hypot(p[1] - q[1]);
    assert!((distance(left, right) - distance(a, b)).abs() < 1.0);
    assert!(
        left[1] - right[1] > 4.5,
        "the eye line should visibly rotate"
    );
    assert!(
        left[0] < a[0] - 3.0 && left[1] > a[1] + 4.0,
        "the face travels forward and down"
    );
}

#[test]
fn photo_pins_move_the_upper_edge_and_hold_the_lower_edge_across_export_intervals() {
    let f = Fixture::new("puppet");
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
    let mut c = clip(&asset.id, 30);
    let pin = |y, travel| PuppetPin {
        label: "Pin".into(),
        x: 0.5,
        y,
        radius: 0.65,
        travel,
        local: None,
        parent: None,
        cycle: None,
        cutout: None,
        joint: None,
        keys: vec![],
    };
    c.props.puppet = Some(Box::new(PuppetRig {
        preset: PuppetMotion::Sway,
        amount: 1.,
        period: 1.,
        pins: vec![pin(0.25, 1.), pin(0.75, 0.)],
    }));
    let mut project = Project {
        width: 64,
        height: 64,
        ..Default::default()
    };
    project.tracks[0].clips.push(c);
    project.assets.push(asset);
    project.validate().unwrap();
    let frames = f.export_frames(&project, "puppet", &[0., 0.25, 0.75]);
    let edge = |frame: &[u8], y| (0..64).find(|&x| pixel(frame, x, y)[0] > 128).unwrap();
    assert_eq!(edge(&frames[0], 16), 32);
    assert!(edge(&frames[1], 16) >= 35);
    assert!(edge(&frames[2], 16) <= 29);
    for frame in &frames {
        assert!(edge(frame, 48).abs_diff(32) <= 1);
    }
    // A custom oval has a hard boundary around a feathered interior. The
    // contrasting edge continues through the protected rows on either side.
    let bounded: PuppetRig = serde_json::from_value(serde_json::json!({
        "preset": "local", "period": 1.0, "amount": 1.0,
        "pins": [{"label":"Custom motion", "x":0.5,"y":0.5,"radius":0.4,"travel":1.0,
            "local":{"radius":[0.25,0.2],"offset":[0.08,0.0],"nod":false}}]
    }))
    .unwrap();
    project.tracks[0].clips[0].props.puppet = Some(Box::new(bounded));
    project.validate().unwrap();
    let custom = f.export_frames(&project, "custom", &[0., 0.5]);
    assert_eq!(edge(&custom[0], 32), 32);
    assert!(edge(&custom[1], 32) >= 36);
    for y in [8, 16, 48, 56] {
        assert_eq!(edge(&custom[0], y), edge(&custom[1], y));
    }
    let pose: PuppetRig = serde_json::from_value(serde_json::json!({
        "preset":"pose","amount":0.45,"period":3.0,"pins":[
          {"label":"Chest","x":0.5,"y":0.75,"radius":0.4,"travel":1.0},
          {"label":"Head","x":0.5,"y":0.25,"parent":0,"radius":0.4,"travel":1.0,
           "keys":[{"time":0.5,"dx":0.125,"dy":0.0},{"time":0.9,"dx":0.0,"dy":0.0}]}
        ]
    }))
    .unwrap();
    project.tracks[0].clips[0].props.puppet = Some(Box::new(pose));
    project.validate().unwrap();
    let poses = f.export_frames(&project, "keyed-bend", &[0., 0.25, 0.5, 0.9]);
    assert_eq!(edge(&poses[0], 16), 32);
    assert!((35..=37).contains(&edge(&poses[1], 16)));
    assert!((39..=41).contains(&edge(&poses[2], 16)));
    assert!(
        (33..39).contains(&edge(&poses[2], 32)),
        "span bends between head and chest"
    );
    assert!(edge(&poses[3], 16).abs_diff(32) <= 1);
    for frame in poses {
        assert!(edge(&frame, 48).abs_diff(32) <= 1);
    }
}
