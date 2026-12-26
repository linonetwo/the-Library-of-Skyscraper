use super::super::{Body, Direction, IDLE, WALK};
use super::{Pin, Shape, Slot::*, Wardrobe};

#[test]
fn change_hair_and_clothes_without_replacing_the_body() {
    let mut doll = Wardrobe {
        body: "base",
        equipped: [
            (Hair, "bun"),
            (InnerTop, "undershirt"),
            (InnerBottom, "briefs"),
            (Coat, "jacket"),
        ]
        .into(),
    };
    let front = [
        None,
        Some(InnerBottom),
        Some(InnerTop),
        Some(Coat),
        Some(Hair),
    ];
    let layers = |d: &Wardrobe<&'static str>| d.layers(&front).copied().collect::<Vec<_>>();
    assert_eq!(
        layers(&doll),
        ["base", "briefs", "undershirt", "jacket", "bun"]
    );
    doll.equipped.remove(&Coat);
    doll.equipped.insert(InnerTop, "swim-top");
    doll.equipped.insert(InnerBottom, "swim-bottom");
    doll.equipped.insert(Hair, "braid");
    assert_eq!(layers(&doll), ["base", "swim-bottom", "swim-top", "braid"]);
    doll.equipped.remove(&InnerTop);
    assert_eq!(layers(&doll), ["base", "swim-bottom", "braid"]);
    doll.equipped.remove(&InnerBottom);
    assert_eq!(layers(&doll), ["base", "braid"]);
}

#[test]
fn fabric_follows_shaped_skin_through_a_full_cycle() {
    use Direction::*;
    let shape = Shape {
        waist: -0.5,
        bust: 0.4,
        calf: 0.3,
        tendon: 0.2,
    };
    let torso = Shape {
        waist: [0., 0.04],
        bust: [0., 0.02],
        ..Shape::default()
    };
    let leg = Shape {
        calf: [0., 0.02],
        tendon: [0.03, 0.],
        ..Shape::default()
    };
    for clip in [IDLE, WALK] {
        for dir in [E, SE, S, SW, W, NW, N, NE] {
            for frame in 0..16 {
                let pose = clip.sample(frame as f32 / 16., dir, Body::default());
                for (bone, deltas) in [(pose.spine, torso), (pose.right.shin, leg)] {
                    let skin = Pin {
                        along: 0.5,
                        normal: 0.07,
                        deltas,
                    };
                    let cloth = Pin {
                        normal: 0.08,
                        ..skin
                    };
                    let [x, y] = skin.place(bone, shape);
                    let [u, v] = cloth.place(bone, shape);
                    assert!(((x - u).hypot(y - v) - 0.01).abs() < 1e-6);
                    assert_ne!([x, y], skin.place(bone, Shape::default()));
                }
            }
        }
    }
}
