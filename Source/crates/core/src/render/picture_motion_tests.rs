use super::*;

const CANVAS: Rect = Rect {
    x: 0,
    y: 0,
    width: 1920,
    height: 1080,
};

fn motion(coordinates: &str) -> Motion {
    Motion::new(coordinates, (1920, 1080)).unwrap()
}

#[test]
fn boxes_follow_a_moving_picture_and_stay_on_the_canvas() {
    // Slides right by 10 px per frame; the picture position is the pixel minus the move.
    let slide = motion("st(3,X-T*10);st(4,Y);");
    let placements: Vec<_> = (0..=20).map(|t| slide.at(f64::from(t))).collect();
    let content = Rect {
        x: 600,
        y: 800,
        width: 700,
        height: 100,
    };
    let boxes = Boxes::around(content, &placements, CANVAS);
    assert_eq!(
        (boxes.source.x, boxes.source.width),
        (600, boxes.output.width)
    );
    assert!(boxes.output.x <= 600 && boxes.output.x + boxes.output.width >= 1500);
    assert!(boxes.output.width <= 904 && boxes.output.height <= 103);
    let far = [motion("st(3,X-5000);st(4,Y-5000);").at(0.)];
    let hidden = Boxes::around(content, &far, CANVAS).output;
    assert_eq!(hidden.intersect(&CANVAS), hidden);
}

#[test]
fn a_picture_filling_the_canvas_keeps_the_whole_canvas() {
    let boxes = Boxes::around(CANVAS, &[UNMOVED], CANVAS);
    assert_eq!((boxes.source, boxes.output), (CANVAS, CANVAS));
}

#[test]
fn placements_invert_and_compare() {
    let turned = motion("st(3,0.5*X+0.25*Y+3);st(4,0.5*Y-0.25*X-7);").at(0.);
    let [x, y] = turned.source(120., 45.);
    let back = turned.canvas(x, y);
    assert!((back[0] - 120.).abs() < 1e-6 && (back[1] - 45.).abs() < 1e-6);
    assert!(!turned.matches(&UNMOVED, CANVAS));
    assert!(motion("st(3,X+0.001);st(4,Y);")
        .at(0.)
        .matches(&UNMOVED, CANVAS));
}
