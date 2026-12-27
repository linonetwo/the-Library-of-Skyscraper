use bevy::{
    camera::ScalingMode,
    light::NotShadowCaster,
    prelude::*,
    render::render_resource::{Extent3d, TextureDimension, TextureFormat},
};
use std::f32::consts::{FRAC_PI_2, FRAC_PI_4, FRAC_PI_6};

const HEIGHT: f32 = 1.62;
const OFFSET: f32 = 0.54;

#[derive(Component)]
pub struct Actor {
    player: bool,
    stride: f32,
}

#[derive(Component)]
pub struct Cape;

fn contact() -> Image {
    let mut pixels = Vec::new();
    for y in 0..64 {
        for x in 0..128 {
            let u = (x as f32 - 63.5) / 64.;
            let v = (y as f32 - 31.5) / 32.;
            let soft = (1. - u * u - v * v).max(0.).powi(2);
            let sole = (1. - ((u.abs() - 0.37) * 3.).powi(2) - (v * 2.).powi(2)).max(0.);
            pixels.extend([25, 13, 31, (105. * soft + 125. * sole) as u8]);
        }
    }
    Image::new(
        Extent3d {
            width: 128,
            height: 64,
            ..default()
        },
        TextureDimension::D2,
        pixels,
        TextureFormat::Rgba8UnormSrgb,
        default(),
    )
}

pub fn spawn(
    mut commands: Commands,
    assets: Res<AssetServer>,
    mut meshes: ResMut<Assets<Mesh>>,
    mut images: ResMut<Assets<Image>>,
    mut materials: ResMut<Assets<StandardMaterial>>,
) {
    let yaw = Quat::from_rotation_y(FRAC_PI_4);
    let shadow = meshes.add(Rectangle::new(0.82, 0.43));
    let ink = materials.add(StandardMaterial {
        base_color_texture: Some(images.add(contact())),
        alpha_mode: AlphaMode::Blend,
        unlit: true,
        ..default()
    });
    // Vertical quads retain world depth. Match their width to the projected
    // height so the eye-level drawings keep their original proportions.
    for (player, width, height, crown, feet) in [
        (true, 418., 984., 0., 214.),
        (false, 471., 1003., 60., 248.),
    ] {
        let metre = HEIGHT / (height - crown);
        let dx = metre * FRAC_PI_6.cos();
        let quad = meshes.add(Rectangle::new(width * dx, height * metre));
        let position = if player { -OFFSET } else { OFFSET };
        commands
            .spawn((
                Actor { player, stride: 0. },
                Transform::from_translation(yaw * Vec3::X * position).with_rotation(yaw),
                Visibility::default(),
            ))
            .with_children(|root| {
                root.spawn((
                    Mesh3d(shadow.clone()),
                    MeshMaterial3d(ink.clone()),
                    NotShadowCaster,
                    Transform::from_xyz(0., 0.022, 0.)
                        .with_rotation(Quat::from_rotation_x(-FRAC_PI_2)),
                ));
                let layers: &[&str] = if player {
                    &["hd2d/hero.png", "hd2d/overlay.png"]
                } else {
                    &["hd2d/peer.png"]
                };
                for (i, &path) in layers.iter().enumerate() {
                    let sign = if player { 1. } else { -1. };
                    let mut layer = root.spawn((
                        Mesh3d(quad.clone()),
                        MeshMaterial3d(materials.add(StandardMaterial {
                            base_color_texture: Some(assets.load(path)),
                            alpha_mode: AlphaMode::Mask(0.5),
                            unlit: true,
                            cull_mode: None,
                            ..default()
                        })),
                        NotShadowCaster,
                        Transform::from_xyz(
                            sign * (width * 0.5 - feet) * dx,
                            height * metre * 0.5 + 0.018,
                            i as f32 * 0.001,
                        )
                        .with_scale(Vec3::new(sign, 1., 1.)),
                    ));
                    if i == 1 {
                        layer.insert(Cape);
                    }
                }
            });
    }
}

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
