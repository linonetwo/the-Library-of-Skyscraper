use super::Direction::*;
use super::*;

const VIEWS: [Direction; 8] = [E, SE, S, SW, W, NW, N, NE];

fn close(a: Point, b: Point) {
    assert!((a[0] - b[0]).hypot(a[1] - b[1]) < 1e-5, "{a:?} != {b:?}");
}

#[test]
fn breathing_does_not_move_either_sole() {
    for view in VIEWS {
        let rest = IDLE.sample(0., view, Body::default());
        let inhale = IDLE.sample(0.5, view, Body::default());
        assert!(inhale.spine.to[1] > rest.spine.to[1]);
        for i in 0..32 {
            let pose = IDLE.sample(i as f32 / 32., view, Body::default());
            assert!(pose.left.planted && pose.right.planted);
            close(pose.left.shin.to, rest.left.shin.to);
            close(pose.right.shin.to, rest.right.shin.to);
        }
    }
}

#[test]
fn planted_foot_cancels_world_motion_in_all_views() {
    for view in VIEWS {
        let project = view.projector();
        for i in 0..64 {
            let phase = i as f32 / 64.;
            let pose = WALK.sample(phase, view, Body::default());
            let (stance, swing, sign, contact) = if i < 32 {
                (pose.left, pose.right, 1., 0.25)
            } else {
                (pose.right, pose.left, -1., 0.75)
            };
            assert!(stance.planted);
            assert_eq!(swing.planted, i % 32 == 0);
            let [x, y] = project(0., phase * WALK.stride, 0.);
            close(
                [x + stance.shin.to[0], y + stance.shin.to[1]],
                project(sign * 0.09, contact * WALK.stride, 0.),
            );
        }
    }
}

#[test]
fn swapping_parts_respects_their_own_pivots_and_the_same_grip() {
    for view in VIEWS {
        let pose = WALK.sample(0.31, view, Body::default());
        let grip = pose.right.grip();
        close(grip.position, pose.right.forearm.to);
        for (pivot, angle) in [([0.01, -0.02], 0.), ([-0.12, 0.07], 1.3)] {
            let part = grip.attach(pivot, angle);
            close(part.map(pivot), pose.right.forearm.to);
            let tip = part.map([pivot[0] + 0.4, pivot[1]]);
            let (s, c) = (grip.radians + angle).sin_cos();
            close(
                tip,
                [grip.position[0] + 0.4 * c, grip.position[1] + 0.4 * s],
            );
        }
    }
}

#[test]
fn longer_arms_change_grips_but_not_boots_or_back_mount() {
    let body = Body::default();
    let a = WALK.sample(0.2, SW, body);
    let b = WALK.sample(
        0.2,
        SW,
        Body {
            arm_length: 0.72,
            ..body
        },
    );
    assert_ne!(a.right.grip().position, b.right.grip().position);
    assert_eq!(a.spine.socket(0.8), b.spine.socket(0.8));
    assert_eq!(a.left.shin, b.left.shin);
    assert_eq!(a.right.shin, b.right.shin);
    assert_eq!(b.left.upper_arm.to, b.left.forearm.from);
}

#[test]
fn one_clock_drives_both_limbs_and_wraps_across_the_last_key() {
    let sample = |phase| WALK.sample(phase, E, Body::default());
    assert_eq!(sample(0.), sample(1.));
    assert_eq!(sample(-0.0625), sample(0.9375));
    assert_eq!(sample(0.25).right.shin.to[0], sample(0.75).left.shin.to[0]);
    assert!(sample(0.).left.shin.to[0] > 0.);
    assert!(WALK.sample(0., S, Body::default()).left.shin.to[1] < 0.);
}

#[test]
fn custom_reference_keys_interpolate_through_the_loop_seam() {
    let keys = [
        Key::default(),
        Key {
            step: 0.2,
            lift: 0.1,
            ..Key::default()
        },
    ];
    let clip = Clip::new(1.5, &keys);
    let expected = E.projector()(0.09, 0.15, 0.05);
    for phase in [0.25, 0.75] {
        let pose = clip.sample(phase, E, Body::default());
        close(pose.left.shin.to, expected);
        assert!(!pose.left.planted);
    }
}

#[test]
fn six_frame_clip_preserves_right_foot_contact_at_four_sixths() {
    let keys = [0., 0., 0.06, 0.10, 0.06, 0.].map(|lift| Key {
        lift,
        ..Key::default()
    });
    let clip = Clip::new(1., &keys);
    let sample = |frame: f32| clip.sample(frame / 6., E, Body::default());
    let pose = sample(4.);
    assert!(!pose.left.planted && pose.right.planted);
    assert_eq!(pose.right.shin.to, E.projector()(-0.09, 0., 0.));
    assert!(!sample(4.01).right.planted);
}
