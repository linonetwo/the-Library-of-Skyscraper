use super::{
    Playback,
    stage::{view, world},
    track::{Phase, Sample},
};
use bevy::{
    image::{CompressedImageFormats, ImageType},
    light::NotShadowCaster,
    math::Affine2,
    prelude::*,
    render::render_resource::AsBindGroup,
    shader::ShaderRef,
};

// Same uncropped 480×448 registration as client/src/spells/demo/cels.ts.
const PX: f32 = 0.0041;
const GEMS: [(f32, f32); 6] = [
    (319., 162.),
    (322., 137.),
    (402., 150.),
    (470., 195.),
    (437., 282.),
    (328., 156.),
];

#[derive(Asset, TypePath, AsBindGroup, Clone, Debug)]
pub struct Ink {
    #[uniform(0)]
    stage: Vec4,
}
impl Material for Ink {
    fn fragment_shader() -> ShaderRef {
        "shaders/ink_strike.wgsl".into()
    }
    fn alpha_mode(&self) -> AlphaMode {
        AlphaMode::Blend
    }
}

#[derive(Component)]
pub enum Piece {
    Actor(bool),
    Shadow(bool),
    Brush,
    Seal,
}

pub fn spawn(
    mut commands: Commands,
    play: Res<Playback>,
    mut meshes: ResMut<Assets<Mesh>>,
    mut images: ResMut<Assets<Image>>,
    mut materials: ResMut<Assets<StandardMaterial>>,
    mut ink: ResMut<Assets<Ink>>,
) {
    let cel = meshes.add(Rectangle::new(480. * PX, 448. * PX));
    let shadow = meshes.add(Ellipse::new(0.30, 0.19));
    let shade = materials.add(StandardMaterial {
        base_color: Color::srgba(0.05, 0.025, 0.045, 0.43),
        alpha_mode: AlphaMode::Blend,
        unlit: true,
        ..default()
    });
    for (caster, file) in [(true, "cast.png"), (false, "hit.png")] {
        let data =
            std::fs::read(play.directory.join(file)).expect("Run ink_strike/prepare.mjs first");
        let image = Image::from_buffer(
            &data,
            ImageType::Extension("png"),
            CompressedImageFormats::NONE,
            true,
            default(),
            default(),
        )
        .expect("Invalid PNG");
        let material = materials.add(StandardMaterial {
            base_color_texture: Some(images.add(image)),
            alpha_mode: AlphaMode::Mask(0.34),
            unlit: true,
            ..default()
        });
        commands.spawn((
            Piece::Actor(caster),
            Mesh3d(cel.clone()),
            MeshMaterial3d(material),
            NotShadowCaster,
        ));
        commands.spawn((
            Piece::Shadow(caster),
            Mesh3d(shadow.clone()),
            MeshMaterial3d(shade.clone()),
            NotShadowCaster,
        ));
    }
    let quad = meshes.add(Rectangle::new(1., 1.));
    for part in [Piece::Brush, Piece::Seal] {
        commands.spawn((
            part,
            Mesh3d(quad.clone()),
            MeshMaterial3d(ink.add(Ink { stage: Vec4::ZERO })),
            NotShadowCaster,
        ));
    }
}

fn poses(sample: &Sample) -> (usize, usize) {
    match sample.phase {
        Phase::Charge(t) => (
            if t < 0.23 {
                0
            } else if t < 0.91 {
                1
            } else {
                2
            },
            0,
        ),
        Phase::Strike(_, t) => (
            if t < 0.46 {
                3
            } else if t < 0.82 {
                4
            } else {
                5
            },
            if t < 0.12 {
                1
            } else if t < 0.31 {
                2
            } else if t < 0.53 {
                3
            } else if t < 0.86 {
                4
            } else {
                5
            },
        ),
        Phase::Break(t) => (
            if t < 0.25 {
                2
            } else if t < 0.7 {
                1
            } else {
                5
            },
            0,
        ),
        Phase::Recover => (5, 0),
        Phase::Idle => (0, 0),
    }
}

fn cel_uv(index: usize, left: bool) -> Affine2 {
    let x = (index % 3) as f32;
    let y = (index / 3) as f32;
    Affine2::from_scale_angle_translation(
        Vec2::new(if left { -1. / 3. } else { 1. / 3. }, 0.5),
        0.,
        Vec2::new((x + if left { 1. } else { 0. }) / 3., y / 2.),
    )
}

fn floor(at: Vec3, height: f32) -> Transform {
    Transform::from_translation(at + Vec3::Y * height)
        .with_rotation(Quat::from_rotation_x(-std::f32::consts::FRAC_PI_2))
}

pub fn paint(
    play: Res<Playback>,
    mut materials: ResMut<Assets<StandardMaterial>>,
    mut ink: ResMut<Assets<Ink>>,
    mut pieces: Query<(
        &Piece,
        &mut Transform,
        &mut Visibility,
        Option<&MeshMaterial3d<StandardMaterial>>,
        Option<&MeshMaterial3d<Ink>>,
    )>,
    mut window: Single<&mut Window>,
) {
    if !play.is_changed() {
        return;
    }
    let current = play.track.sample(play.tick);
    let rot = view().rotation;
    window.title = format!(
        "Ink strike · {:.2} · {}",
        play.tick,
        current
            .as_ref()
            .map_or("–".into(), |s| format!("HP {}", s.hp))
    );
    for (part, mut transform, mut visible, standard, fx) in &mut pieces {
        *visible = Visibility::Hidden;
        let Some(s) = &current else { continue };
        let origin = world(s.actor);
        let target = world(s.target);
        let left = (target - origin).dot(rot * Vec3::X) < 0.;
        let (caster, hit) = poses(s);
        let tilt = if s.down {
            if left { -0.38 } else { 0.38 }
        } else {
            0.
        };
        let body = rot * Quat::from_rotation_z(tilt);
        // Pivot around the planted heel, rather than putting the outside
        // shoe below the floor when the interrupted caster recoils.
        let heel = Vec3::X * (if left { 65. } else { -65. } * PX);
        let pivot = origin + (rot * heel - body * heel);
        match *part {
            Piece::Actor(source) => {
                let (at, frame, orientation) = if source {
                    (pivot, caster, body)
                } else {
                    (target, hit, rot)
                };
                *transform = Transform::from_translation(at + orientation * Vec3::Y * (196. * PX))
                    .with_rotation(orientation);
                let uv = cel_uv(frame, left);
                let handle = &standard.unwrap().0;
                if materials.get(handle).unwrap().uv_transform != uv {
                    materials.get_mut(handle).unwrap().uv_transform = uv;
                }
            }
            Piece::Shadow(source) => {
                *transform = floor(if source { origin } else { target }, 0.004)
            }
            Piece::Seal | Piece::Brush => {
                let (x, y) = GEMS[caster];
                let dx = if left { 240. - x } else { x - 240. };
                let tip = pivot + body * Vec3::new(dx * PX, (420. - y) * PX, 0.025);
                let (phase, age) = match (part, s.phase) {
                    (Piece::Seal, Phase::Strike(point, t)) => {
                        *transform = floor(world(point), 0.009).with_scale(Vec3::splat(1.72));
                        (3., t)
                    }
                    (Piece::Brush, Phase::Strike(point, t)) if t < 0.42 => {
                        let end = world(point) + Vec3::Y * 0.045;
                        let delta = rot.inverse() * (end - tip);
                        let angle = delta.y.atan2(delta.x);
                        *transform = Transform::from_translation((end + tip) * 0.5)
                            .with_rotation(rot * Quat::from_rotation_z(angle))
                            .with_scale(Vec3::new(delta.truncate().length(), 0.46, 1.));
                        (2., t)
                    }
                    (Piece::Brush, Phase::Charge(t) | Phase::Break(t)) => {
                        let broken = matches!(s.phase, Phase::Break(_));
                        *transform = Transform::from_translation(tip)
                            .with_rotation(rot)
                            .with_scale(Vec3::splat(if broken { 1. } else { 0.74 }));
                        (if broken { 1. } else { 0. }, t)
                    }
                    _ => continue,
                };
                ink.get_mut(&fx.unwrap().0).unwrap().stage =
                    Vec4::new(phase, age, play.track.half, 0.);
            }
        }
        *visible = Visibility::Visible;
    }
}
