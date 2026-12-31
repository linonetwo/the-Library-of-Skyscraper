//! Night-gallery lighting and cutaway study, in metres.
use bevy::{
    camera::ScalingMode, core_pipeline::tonemapping::Tonemapping, light::NotShadowCaster,
    prelude::*, scene::SceneInstanceReady,
};
use std::f32::consts::FRAC_PI_2;
#[path = "gallery/actors.rs"]
mod actors;

fn main() {
    App::new()
        .add_plugins(DefaultPlugins.set(WindowPlugin {
            primary_window: Some(Window {
                resolution: (1100, 720).into(),
                ..default()
            }),
            ..default()
        }))
        .insert_resource(AmbientLight::NONE)
        .insert_resource(ClearColor(Color::srgb_u8(23, 29, 57)))
        .add_systems(
            Startup,
            (
                view,
                levels,
                guardrails,
                inlay_and_posts,
                actors::spawn::<false>,
            ),
        )
        .add_systems(Update, (actors::update, capture).chain())
        .run();
}

const NEAR: f32 = 3.2;
const FAR: f32 = 8.9;

fn capture(mut commands: Commands, mut frame: Local<u32>, mut exit: MessageWriter<AppExit>) {
    use bevy::render::view::screenshot::{Screenshot, save_to_disk};
    let Some(path) = std::env::var_os("GALLERY_CAPTURE") else {
        return;
    };
    *frame += 1;
    if *frame == 40 {
        commands
            .spawn(Screenshot::primary_window())
            .observe(save_to_disk(path));
    }
    if *frame == 55 {
        exit.write(AppExit::Success);
    }
}

fn view(mut commands: Commands) {
    let focus = Vec3::Y * 0.81;
    commands.spawn((
        Camera3d::default(),
        bevy::camera::Exposure { ev100: 2.25 },
        Tonemapping::Reinhard,
        Projection::Orthographic(OrthographicProjection {
            scaling_mode: ScalingMode::FixedVertical {
                viewport_height: if std::env::var_os("GALLERY_WIDE").is_some() {
                    FAR
                } else {
                    NEAR
                },
            },
            ..OrthographicProjection::default_3d()
        }),
        Transform::from_translation(focus + Vec3::new(10., 8.16497, 10.))
            .looking_at(focus, Vec3::Y),
    ));
}

fn levels(
    mut commands: Commands,
    assets: Res<AssetServer>,
    mut meshes: ResMut<Assets<Mesh>>,
    mut materials: ResMut<Assets<StandardMaterial>>,
) {
    let tile = meshes.add(Cuboid::new(0.988, 0.20, 0.988));
    let colors = ["d1bca8", "ccbbaf", "dfcfb9", "93624a", "83523c", "886052"];
    let palette = colors.map(|c| materials.add(Color::from(Srgba::hex(c).unwrap())));
    let bay = assets.load(GltfAssetLabel::Scene(0).from_asset("archive-bay.glb"));
    let lamp = assets.load(GltfAssetLabel::Scene(0).from_asset("gallery-lamp.glb"));
    suspended_light(&mut commands, lamp.clone());
    for level in [0., -3.35] {
        for i in -10i32..10 {
            for j in -10i32..10 {
                let (x, z) = (i as f32 + 0.5, j as f32 + 0.5);
                let landing = x.abs() < 4. && z.abs() < 4.;
                let bridge = (x.abs() < 1. && z > 0.) || z.abs() < 1.;
                let stacks = z == -3.5 && x.abs() < 8.;
                if level == 0. && !landing && !bridge && !stacks {
                    continue;
                }
                let index =
                    ((i * i + j * 7 + i * j).rem_euclid(3) + if landing { 0 } else { 3 }) as usize;
                commands.spawn((
                    Mesh3d(tile.clone()),
                    MeshMaterial3d(palette[index].clone()),
                    Transform::from_xyz(x, level - 0.10, z),
                ));
            }
        }
        for side in [-1., 1.] {
            for k in [1., 3., 5., 7.] {
                commands.spawn((
                    SceneRoot(bay.clone()),
                    Transform::from_xyz(k * side, level, -3.59),
                ));
                if level < 0. {
                    commands.spawn((
                        SceneRoot(bay.clone()),
                        Transform::from_xyz(k * side, level, 4.3),
                    ));
                }
            }
            let lights = if level == 0. {
                [(3.55, 3.55), (3.55, -2.55)]
            } else {
                [(4.8, 5.25), (5.4, -1.9)]
            };
            for (x, z) in lights {
                let pos = Vec3::new(x * side, level, z);
                commands
                    .spawn((SceneRoot(lamp.clone()), Transform::from_translation(pos)))
                    .observe(translucent_lamp);
                commands.spawn((
                    PointLight {
                        color: Color::srgb_u8(255, 190, 113),
                        intensity: 1560.,
                        range: 7.,
                        shadows_enabled: level == 0.,
                        ..default()
                    },
                    Transform::from_translation(pos + Vec3::Y * 1.61),
                ));
            }
        }
    }
}

fn guardrails(mut commands: Commands, assets: Res<AssetServer>) {
    let rail = assets.load(GltfAssetLabel::Scene(0).from_asset("gallery-rail.glb"));
    for side in [-1., 1.] {
        for k in [-2.1, 2.50] {
            commands.spawn((
                SceneRoot(rail.clone()),
                Transform::from_xyz(3.93 * side, 0., k)
                    .with_rotation(Quat::from_rotation_y(FRAC_PI_2))
                    .with_scale(Vec3::new(if k > 0. { 1.46 } else { 1.06 }, 1., 1.)),
            ));
        }
        commands.spawn((
            SceneRoot(rail.clone()),
            Transform::from_xyz(2.46 * side, 0., 3.93).with_scale(Vec3::new(1.46, 1., 1.)),
        ));
        for z in [5., 7., 9.] {
            commands.spawn((
                SceneRoot(rail.clone()),
                Transform::from_xyz(side * 0.935, 0., z)
                    .with_rotation(Quat::from_rotation_y(FRAC_PI_2)),
            ));
            for end in [-0.935, 0.935] {
                commands.spawn((
                    SceneRoot(rail.clone()),
                    Transform::from_xyz(side * z, 0., end),
                ));
            }
        }
    }
}

fn inlay_and_posts(
    mut commands: Commands,
    mut meshes: ResMut<Assets<Mesh>>,
    mut materials: ResMut<Assets<StandardMaterial>>,
) {
    let trim = materials.add(Color::srgb_u8(185, 128, 58));
    let slate = materials.add(Color::srgb_u8(47, 81, 91));
    let stone = meshes.add(Cuboid::new(0.48, 3.15, 0.48));
    let end = meshes.add(Cuboid::new(0.245, 0.96, 0.245));
    let cap = meshes.add(Cuboid::new(0.275, 0.045, 0.275));
    for x in [-3.55, 3.55] {
        for z in [-2.55, 3.55] {
            commands.spawn((
                Mesh3d(stone.clone()),
                MeshMaterial3d(slate.clone()),
                Transform::from_xyz(x, -1.775, z),
            ));
        }
    }
    for side in [-1., 1.] {
        for (x, z) in [
            (side * 3.93, 3.93),
            (side * 0.935, 3.93),
            (side * 3.93, 0.935),
            (side * 3.93, -0.935),
        ] {
            commands.spawn((
                Mesh3d(end.clone()),
                MeshMaterial3d(slate.clone()),
                Transform::from_xyz(x, 0.48, z),
            ));
            commands.spawn((
                Mesh3d(cap.clone()),
                MeshMaterial3d(trim.clone()),
                Transform::from_xyz(x, 0.93, z),
            ));
        }
    }
    for (radius, material) in [(1.52, trim.clone()), (1.44, slate), (1.25, trim.clone())] {
        commands.spawn((
            Mesh3d(meshes.add(Torus::new(radius - 0.018, radius + 0.018))),
            MeshMaterial3d(material),
            Transform::from_xyz(0., 0.001, 0.),
        ));
    }
    let spoke = meshes.add(Cuboid::new(0.11, 0.009, 1.09));
    for i in 0..8 {
        let angle = i as f32 * FRAC_PI_2 / 2.;
        commands.spawn((
            Mesh3d(spoke.clone()),
            MeshMaterial3d(trim.clone()),
            Transform::from_xyz(angle.sin() * 0.68, 0.006, angle.cos() * 0.68)
                .with_rotation(Quat::from_rotation_y(angle)),
        ));
    }
}

fn suspended_light(commands: &mut Commands, lamp: Handle<Scene>) {
    // A suspended blue reading light, high enough to clear the camera crop.
    let ceiling = Vec3::new(-2., 6., -1.);
    commands
        .spawn((
            SceneRoot(lamp),
            Transform::from_translation(ceiling + Vec3::Y * 1.61)
                .with_rotation(Quat::from_rotation_x(std::f32::consts::PI)),
        ))
        .observe(translucent_lamp);
    commands.spawn((
        PointLight {
            color: Color::srgb_u8(143, 177, 255),
            intensity: 17000.,
            range: 18.,
            shadows_enabled: true,
            ..default()
        },
        Transform::from_translation(ceiling),
    ));
}

fn translucent_lamp(
    event: On<SceneInstanceReady>,
    children: Query<&Children>,
    mut commands: Commands,
) {
    for child in children.iter_descendants(event.entity) {
        commands.entity(child).insert(NotShadowCaster);
    }
}
