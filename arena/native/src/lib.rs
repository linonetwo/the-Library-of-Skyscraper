pub mod pcg_art_1229;
pub mod pose;

use bevy::{camera::ScalingMode, core_pipeline::tonemapping::Tonemapping, prelude::*};

const ARM: &str = "sleeve.glb";

#[bevy_main]
pub fn main() {
    App::new()
        .add_plugins(DefaultPlugins.set(WindowPlugin {
            primary_window: Some(Window {
                title: "Arena · Rig studio".into(),
                resolution: (760, 680).into(),
                ..default()
            }),
            ..default()
        }))
        .insert_resource(ClearColor(Color::srgb_u8(32, 43, 60)))
        .insert_resource(AmbientLight::NONE)
        .add_systems(Startup, studio)
        .add_systems(Update, (play, turntable))
        .run();
}

#[derive(Resource)]
struct Motion(Handle<AnimationGraph>, AnimationNodeIndex);

fn studio(
    mut commands: Commands,
    assets: Res<AssetServer>,
    mut graphs: ResMut<Assets<AnimationGraph>>,
) {
    let (graph, node) =
        AnimationGraph::from_clip(assets.load(GltfAssetLabel::Animation(0).from_asset(ARM)));
    commands.insert_resource(Motion(graphs.add(graph), node));
    commands.spawn(SceneRoot(
        assets.load(GltfAssetLabel::Scene(0).from_asset(ARM)),
    ));
    let focus = Vec3::new(0., 0., 0.14);
    commands.spawn((
        Camera3d::default(),
        bevy::camera::Exposure { ev100: 1.5 },
        Tonemapping::None,
        Msaa::Off,
        Projection::Orthographic(OrthographicProjection {
            scaling_mode: ScalingMode::AutoMin {
                min_width: 1.0,
                min_height: 0.97,
            },
            ..OrthographicProjection::default_3d()
        }),
        Transform::from_translation(focus + Vec3::new(1., 0.816497, 1.)).looking_at(focus, Vec3::Y),
    ));
    for (position, color, power) in [
        ((1.3, 1.6, 0.8), (255, 230, 201), 540.),
        ((-0.8, 0.4, -0.6), (154, 222, 255), 190.),
        ((0.2, -0.6, 1.0), (255, 216, 180), 90.),
    ] {
        commands.spawn((
            PointLight {
                color: Color::srgb_u8(color.0, color.1, color.2),
                intensity: power,
                ..default()
            },
            Transform::from_translation(position.into()),
        ));
    }
}

fn play(
    mut commands: Commands,
    clip: Res<Motion>,
    mut players: Query<(Entity, &mut AnimationPlayer), Added<AnimationPlayer>>,
) {
    for (entity, mut player) in &mut players {
        player.play(clip.1).repeat();
        commands
            .entity(entity)
            .insert(AnimationGraphHandle(clip.0.clone()));
    }
}

fn turntable(
    touches: Res<Touches>,
    mouse: Res<ButtonInput<MouseButton>>,
    movement: Res<bevy::input::mouse::AccumulatedMouseMotion>,
    mut models: Query<&mut Transform, With<SceneRoot>>,
) {
    let drag = touches
        .iter()
        .next()
        .map(|touch| touch.delta().x)
        .unwrap_or_else(|| {
            if mouse.pressed(MouseButton::Left) {
                movement.delta.x
            } else {
                0.
            }
        });
    for mut model in &mut models {
        model.rotate_y(drag * 0.009);
    }
}
