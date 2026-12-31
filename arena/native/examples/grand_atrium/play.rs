use super::{VIEW, cel};
use bevy::{camera::ScalingMode, prelude::*};
use std::path::PathBuf;

#[path = "walk.rs"]
mod walk;
pub use walk::Blockers;
use walk::{Feet, ROUTE, START, Support};

#[derive(Resource)]
pub struct Walker {
    feet: Feet,
    cut: bool,
    target: Option<usize>,
    zoom: f32,
}

impl Default for Walker {
    fn default() -> Self {
        Self {
            feet: START,
            cut: true,
            target: None,
            zoom: 6.4,
        }
    }
}

pub fn install(app: &mut App) {
    app.init_resource::<Walker>()
        .add_systems(Startup, cel::spawn::<true>)
        .add_systems(Update, (move_player, follow, cutaway).chain());
    if let Some(dir) = std::env::var_os("ATRIUM_PROOF") {
        app.insert_resource(Proof {
            dir: dir.into(),
            frame: 0,
            shot: 0,
        })
        .add_systems(Update, proof.before(move_player));
    }
}

fn move_player(
    keys: Res<ButtonInput<KeyCode>>,
    time: Res<Time>,
    obstacles: Res<Blockers>,
    mut state: ResMut<Walker>,
    mut player: Single<(&mut cel::Actor, &mut Transform)>,
    mut cape: Single<&mut Visibility, With<cel::Cape>>,
    proof: Option<Res<Proof>>,
) {
    use KeyCode::*;
    let state = &mut *state;
    if keys.just_pressed(KeyR) || keys.just_pressed(KeyT) {
        *state = Walker::default();
        if keys.just_pressed(KeyT) {
            state.target = Some(0);
        }
    }
    if keys.just_pressed(KeyX) {
        state.cut = !state.cut;
    }
    if keys.just_pressed(Space) {
        state.zoom = if state.zoom < 8. { 10. } else { 6.4 };
    }
    if keys.just_pressed(KeyC) {
        **cape = if **cape == Visibility::Hidden {
            Visibility::Inherited
        } else {
            Visibility::Hidden
        };
    }
    let axis = |a, b| (keys.pressed(a) as i8 - keys.pressed(b) as i8) as f32;
    let (actor, pose) = &mut *player;
    debug_assert!(actor.player);
    let screen = pose.rotation * Vec3::new(axis(KeyD, KeyA), 0., axis(KeyS, KeyW));
    let input = screen.xz() + Vec2::new(axis(ArrowRight, ArrowLeft), axis(ArrowDown, ArrowUp));
    let before = state.feet.pos;
    let stride = time.delta_secs().min(0.1) * if keys.pressed(ShiftLeft) { 5.5 } else { 3. };
    if input != Vec2::ZERO {
        state.target = None;
        state.feet.advance(input.normalize() * stride, &obstacles);
    } else if let Some(i) = state.target {
        let step = match &proof {
            Some(run) if run.frame == 0 => 0., // hold exactly at each screenshot waypoint
            // Skip intermediate renders only; advance still checks every 5 cm.
            Some(_) => 16.,
            None => stride,
        };
        state
            .feet
            .advance((ROUTE[i] - before).clamp_length_max(step), &obstacles);
        if state.feet.pos.distance(ROUTE[i]) < 0.001 {
            state.target = (i + 1 < ROUTE.len()).then_some(i + 1);
        } else if step > 0. && state.feet.pos == before {
            if proof.is_some() {
                panic!("blocked at waypoint {i}: {:?}", state.feet);
            }
            state.target = None;
        }
    }
    let distance = state.feet.pos.distance(before);
    actor.stride += distance * 12.;
    pose.translation = state.feet.world();
    // The server uses a continuous ramp. Keep the cel's soles on the visible treads.
    if matches!(state.feet.support, Support::Flight(_)) {
        pose.translation.y = (pose.translation.y * 5.).ceil() / 5.;
    }
    pose.scale.y = 1.
        + 0.004 * (time.elapsed_secs() * 2.3).sin()
        + if distance > 0. {
            0.012 * actor.stride.sin()
        } else {
            0.
        };
}

fn follow(state: Res<Walker>, mut view: Single<(&mut Transform, &mut Projection), With<Camera3d>>) {
    let (pose, projection) = &mut *view;
    // Track the smooth support height, not the cel's footstep animation.
    pose.translation = state.feet.world() + Vec3::Y * (cel::HEIGHT * 0.5) + VIEW * 5.;
    if let Projection::Orthographic(p) = &mut **projection {
        p.scaling_mode = ScalingMode::FixedVertical {
            viewport_height: state.zoom,
        };
    }
}

/// Static world bounds; module roots move out of sight as a unit. Lights continue
/// illuminating the room when the camera sections the lamp housing.
#[derive(Component)]
pub struct Cut {
    center: Vec3,
    half: Vec3,
}

#[derive(Component)]
pub struct Flight(pub i32);

impl Cut {
    pub fn upright(base: Vec3, extent: Vec2, height: f32) -> Self {
        Self {
            center: base + Vec3::Y * height * 0.5,
            half: Vec3::new(extent.x, height * 0.5, extent.y),
        }
    }
    pub fn new(center: Vec3, rotation: Quat, size: Vec3) -> Self {
        let axes = Mat3::from_quat(rotation);
        Self {
            center,
            half: (axes.x_axis.abs() * size.x
                + axes.y_axis.abs() * size.y
                + axes.z_axis.abs() * size.z)
                * 0.5,
        }
    }
    fn blocks(&self, feet: Vec3, zoom: f32, view: Mat3) -> bool {
        let d = self.center - feet;
        if d.y + self.half.y < 0.15 {
            return false;
        }
        let rel = view * (d - Vec3::Y * (cel::HEIGHT * 0.5));
        let extent = view.abs() * self.half;
        if rel.z + extent.z <= 0. {
            return false;
        }
        // Open a local window through overhead floors, but only a silhouette-wide
        // slit through low foreground obstacles. Keep neighbouring routes visible.
        let overhead = d.y - self.half.y > 1.8;
        let gap = (rel.truncate().abs() - extent.truncate()).max(Vec2::ZERO);
        if overhead {
            gap.x < zoom * 0.85 && gap.y < zoom * 0.55
        } else {
            (gap / Vec2::new(0.58, 1.1)).length_squared() < 1.
        }
    }
}

fn cutaway(
    state: Res<Walker>,
    camera: Single<&Transform, With<Camera3d>>,
    mut parts: Query<(&Cut, Option<&Flight>, &mut Visibility)>,
    mut previous: Local<Option<(Vec3, f32, bool)>>,
) {
    let feet = state.feet.world();
    let key = (feet, state.zoom, state.cut);
    if *previous == Some(key) {
        return;
    }
    *previous = Some(key);
    let view = Mat3::from_quat(camera.rotation.inverse());
    for (bounds, flight, mut visibility) in &mut parts {
        let carrying = flight.is_some_and(|f| state.feet.support == Support::Flight(f.0));
        let hidden = state.cut && !carrying && bounds.blocks(feet, state.zoom, view);
        visibility.set_if_neq(if hidden {
            Visibility::Hidden
        } else {
            Visibility::Inherited
        });
    }
}

#[test]
fn manual_controls_drive_camera_and_cutaway() {
    use std::time::Duration;
    let mut app = App::new();
    app.init_resource::<Walker>()
        .init_resource::<Blockers>()
        .init_resource::<ButtonInput<KeyCode>>()
        .init_resource::<Time>()
        .add_systems(Update, (move_player, follow, cutaway).chain());
    let world = app.world_mut();
    world
        .resource_mut::<Time>()
        .advance_by(Duration::from_secs_f32(0.1));
    let player = world
        .spawn((
            cel::Actor {
                player: true,
                stride: 0.,
            },
            Transform::from_rotation(Quat::from_rotation_y(std::f32::consts::FRAC_PI_4)),
        ))
        .id();
    let cape = world.spawn((cel::Cape, Visibility::Inherited)).id();
    let camera = world
        .spawn((
            Camera3d::default(),
            Transform::from_translation(VIEW).looking_at(Vec3::ZERO, Vec3::Y),
        ))
        .id();
    let ceiling = world
        .spawn((
            Cut::new(START.world() + VIEW * 0.6, Quat::IDENTITY, Vec3::ONE),
            Visibility::Inherited,
        ))
        .id();
    let mut keys = world.resource_mut::<ButtonInput<KeyCode>>();
    keys.press(KeyCode::KeyD);
    keys.press(KeyCode::KeyC);
    app.update();
    let world = app.world_mut();
    let foot = world.get::<Transform>(player).unwrap().translation;
    assert!(foot.x > START.pos.x && foot.z < START.pos.y);
    assert!(
        world
            .get::<Transform>(camera)
            .unwrap()
            .translation
            .abs_diff_eq(foot + Vec3::Y * 0.81 + VIEW * 5., 0.0001)
    );
    for id in [cape, ceiling] {
        assert_eq!(world.get::<Visibility>(id), Some(&Visibility::Hidden));
    }
    let mut keys = world.resource_mut::<ButtonInput<KeyCode>>();
    keys.reset_all();
    keys.press(KeyCode::KeyR);
    keys.press(KeyCode::KeyX);
    app.update();
    assert_eq!(
        app.world().get::<Transform>(player).unwrap().translation,
        START.world()
    );
    assert_eq!(
        app.world().get::<Visibility>(ceiling),
        Some(&Visibility::Inherited)
    );
}

// Reproducible screenshot evidence: same controls, support checks and camera as play.
#[derive(Resource)]
struct Proof {
    dir: PathBuf,
    frame: u32,
    shot: usize,
}

fn proof(
    mut c: Commands,
    mut state: ResMut<Walker>,
    mut run: ResMut<Proof>,
    mut exit: MessageWriter<AppExit>,
) {
    use bevy::render::view::screenshot::{Screenshot, save_to_disk};
    run.frame += 1;
    let shot = match run.shot {
        0 => {
            state.cut = false;
            if run.frame < 28 {
                return;
            }
            "before"
        }
        1 => {
            state.cut = true;
            if run.frame < 8 {
                return;
            }
            "after"
        }
        2 => {
            if run.frame == 1 {
                state.target = Some(0);
            }
            if state.target != Some(4) {
                return;
            }
            "west"
        }
        3 => {
            if state.target != Some(8) {
                return;
            }
            "bridge"
        }
        4 => {
            if state.target != Some(12) {
                return;
            }
            "east"
        }
        5 => {
            if state.target.is_some() {
                return;
            }
            "top"
        }
        _ => {
            if run.frame >= 10 {
                exit.write(AppExit::Success);
            }
            return;
        }
    };
    c.spawn(Screenshot::primary_window())
        .observe(save_to_disk(run.dir.join(format!("atrium-{shot}.png"))));
    run.shot += 1;
    run.frame = 0;
}
