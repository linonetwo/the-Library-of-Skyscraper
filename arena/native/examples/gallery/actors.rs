use bevy::{camera::ScalingMode, prelude::*};
#[path = "cel.rs"]
mod cel;
pub use cel::spawn;
use cel::{Actor, Cape, OFFSET};

pub fn update(
    keys: Res<ButtonInput<KeyCode>>,
    time: Res<Time>,
    mut actors: Query<(&mut Actor, &mut Transform)>,
    mut cape: Single<&mut Visibility, With<Cape>>,
    mut camera: Single<(&mut Projection, &mut Transform), (With<Camera3d>, Without<Actor>)>,
) {
    if keys.just_pressed(KeyCode::KeyC) {
        **cape = if **cape == Visibility::Hidden {
            Visibility::Inherited
        } else {
            Visibility::Hidden
        };
    }
    let (projection, view) = &mut *camera;
    let Projection::Orthographic(ortho) = &mut **projection else {
        return;
    };
    if keys.just_pressed(KeyCode::Space) {
        if let ScalingMode::FixedVertical { viewport_height } = &mut ortho.scaling_mode {
            *viewport_height = if *viewport_height == super::NEAR {
                super::FAR
            } else {
                super::NEAR
            };
        }
    }
    let axis = |a, b| (keys.pressed(a) as i8 - keys.pressed(b) as i8) as f32;
    let input = Vec3::new(
        axis(KeyCode::KeyD, KeyCode::KeyA),
        0.,
        axis(KeyCode::KeyS, KeyCode::KeyW),
    )
    .normalize_or_zero();
    for (mut actor, mut pose) in &mut actors {
        let mut step = 0.;
        if actor.player {
            let delta = pose.rotation * input * time.delta_secs().min(0.05) * 2.;
            let next =
                (pose.translation + delta).clamp(Vec3::new(-3., 0., -2.8), Vec3::new(3., 0., 3.));
            let distance = next.distance(pose.translation);
            if distance > 0. {
                actor.stride += distance * 12.;
                step = actor.stride.sin() * 0.012;
            }
            pose.translation = next;
            view.translation =
                next + pose.rotation * Vec3::X * OFFSET + Vec3::new(10., 8.16497 + 0.81, 10.);
        }
        let phase = if actor.player { 0. } else { 2. };
        pose.scale.y = 1. + (time.elapsed_secs() * 2.3 + phase).sin() * 0.004 + step;
    }
}
