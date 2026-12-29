//! cargo run --example pcg_art_1229
//! Set PCG_ART_CAPTURE=/tmp/pcg-art.png to save one frame and exit.
//! ARENA_LAYOUT_FILE=layout.json replaces the demo. Room half-width in metres defaults to 3.
//! `{"rooms":[{"x":0,"z":0,"fittings":[{"kind":"WritingDesk","x":-1.65,"z":1.85,"lit":true}]}]}`
use arena_native::pcg_art_1229::{Module, Module::*, ModuleKit};
use bevy::{camera::ScalingMode, core_pipeline::tonemapping::Tonemapping, prelude::*};
use serde::Deserialize;

#[derive(Resource, Deserialize)]
struct Layout {
    rooms: Vec<Room>,
}

#[derive(Deserialize)]
struct Room {
    x: f32,
    z: f32,
    #[serde(default)]
    half: Option<u8>,
    fittings: Vec<Fitting>,
}

#[derive(Deserialize)]
struct Fitting {
    #[serde(deserialize_with = "module")]
    kind: Module,
    x: f32,
    z: f32,
    #[serde(default)]
    lit: bool,
}

fn module<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Module, D::Error> {
    match String::deserialize(d)?.as_str() {
        "Archive" => Ok(Archive),
        "WritingDesk" => Ok(WritingDesk),
        "SteamWall" => Ok(SteamWall),
        "Settle" => Ok(Settle),
        name => Err(serde::de::Error::unknown_variant(
            name,
            &["Archive", "WritingDesk", "SteamWall", "Settle"],
        )),
    }
}

impl Room {
    fn side(&self) -> usize {
        2 * usize::from(self.half.unwrap_or(3))
    }

    fn position(&self, f: &Fitting) -> Transform {
        Transform::from_xyz(self.x + f.x, 0., self.z + f.z)
    }
}

fn main() {
    let mut app = App::new();
    if let Some(file) = std::env::var_os("ARENA_LAYOUT_FILE") {
        let data =
            std::fs::read(&file).unwrap_or_else(|e| panic!("ARENA_LAYOUT_FILE {file:?}: {e}"));
        let layout: Layout = serde_json::from_slice(&data)
            .unwrap_or_else(|e| panic!("ARENA_LAYOUT_FILE {file:?}: {e}"));
        assert!(
            !layout.rooms.is_empty(),
            "ARENA_LAYOUT_FILE requires at least one room"
        );
        app.insert_resource(layout);
    }
    app.add_plugins(DefaultPlugins.set(WindowPlugin {
        primary_window: Some(Window {
            resolution: (1280, 800).into(),
            ..default()
        }),
        ..default()
    }))
    .insert_resource(ClearColor(Color::srgb_u8(23, 29, 57)))
    .insert_resource(AmbientLight::NONE)
    .add_systems(Startup, setup)
    .add_systems(Update, capture)
    .run();
}

fn setup(
    mut c: Commands,
    mut meshes: ResMut<Assets<Mesh>>,
    mut materials: ResMut<Assets<StandardMaterial>>,
    layout: Option<Res<Layout>>,
) {
    let kit = ModuleKit::new(&mut meshes, &mut materials);
    let demo = [Room {
        x: 0.,
        z: 0.,
        half: None,
        fittings: [
            (Archive, -2., -1.5),
            (SteamWall, 0., -1.5),
            (Archive, 2., -1.5),
            (WritingDesk, -1.45, 0.48),
            (Settle, 1.35, 0.48),
        ]
        .map(|(kind, x, z)| Fitting {
            kind,
            x,
            z,
            lit: true,
        })
        .into(),
    }];
    let rooms = layout
        .as_ref()
        .map_or(demo.as_slice(), |l| l.rooms.as_slice());
    let mut lo = Vec3::splat(f32::INFINITY);
    let mut hi = -lo;
    let tile = meshes.add(Cuboid::new(0.99, 0.16, 0.99));
    let colors =
        ["d1bca8", "ccbbaf", "dfcfb9"].map(|s| materials.add(Color::from(Srgba::hex(s).unwrap())));
    for room in rooms {
        let width = room.side();
        let depth = if layout.is_some() { width } else { 4 };
        let center = Vec3::new(room.x, 0., room.z);
        let extent = Vec3::new(width as f32, 0., depth as f32) * 0.5;
        lo = lo.min(center - extent);
        hi = hi.max(center + extent);
        for f in &room.fittings {
            kit.spawn_module(&mut c, f.kind, room.position(f), f.lit);
        }
        for i in 0..width {
            for j in 0..depth {
                c.spawn((
                    Mesh3d(tile.clone()),
                    MeshMaterial3d(colors[(i + j * 2) % 3].clone()),
                    Transform::from_xyz(
                        room.x + i as f32 + 0.5 - extent.x,
                        -0.08,
                        room.z + j as f32 + 0.5 - extent.z,
                    ),
                ));
            }
        }
        lights(&mut c, center, rooms.len() <= 2);
    }
    let focus = (lo + hi) * 0.5 + Vec3::Y * 0.95;
    let span = hi - lo;
    let height = if layout.is_some() {
        // Front-row fittings may sit beyond every room light.
        c.spawn((
            DirectionalLight {
                color: Color::srgb_u8(218, 226, 255),
                illuminance: 16.,
                ..default()
            },
            Transform::from_xyz(0.4, 0.3, 1.).looking_at(Vec3::ZERO, Vec3::Y),
        ));
        // Project floor extents onto the camera's up/right axes; reserve space for tall shelves.
        (2.9 + span.x * 0.17 + span.z * 0.41).max(0.5 + span.x * 0.61 + span.z * 0.25)
    } else {
        5.35
    };
    c.spawn((
        Camera3d::default(),
        bevy::camera::Exposure { ev100: 2.25 },
        Tonemapping::Reinhard,
        Projection::Orthographic(OrthographicProjection {
            scaling_mode: ScalingMode::FixedVertical {
                viewport_height: height,
            },
            ..OrthographicProjection::default_3d()
        }),
        Transform::from_translation(
            focus + Vec3::new(4., 5., 10.).normalize() * (12. + span.length()),
        )
        .looking_at(focus, Vec3::Y),
    ));
}

fn lights(c: &mut Commands, center: Vec3, shadows: bool) {
    for (p, color, intensity) in [
        ((-2., 4., 2.), (255, 202, 148), 3500.),
        ((3., 2.8, 1.), (255, 190, 113), 1900.),
        ((0., 5., -3.), (143, 177, 255), 8500.),
    ] {
        c.spawn((
            PointLight {
                color: Color::srgb_u8(color.0, color.1, color.2),
                intensity,
                range: 12.,
                shadows_enabled: shadows,
                ..default()
            },
            Transform::from_translation(center + Vec3::from(p)),
        ));
    }
}

#[test]
fn editor_offsets_are_local() {
    let layout:Layout = serde_json::from_str(r#"{"rooms":[{"x":0,"z":0,"fittings":[]},{"x":6,"z":-6,"fittings":[{"kind":"WritingDesk","x":-1.65,"z":1.85,"lit":true}]}]}"#).unwrap();
    let room = &layout.rooms[1];
    let f = &room.fittings[0];
    assert_eq!(f.kind, WritingDesk);
    assert!(f.lit);
    assert!(
        room.position(f)
            .translation
            .abs_diff_eq(Vec3::new(4.35, 0., -4.15), 0.0001)
    );
}

fn capture(mut c: Commands, mut frame: Local<u32>) {
    use bevy::render::view::screenshot::{Screenshot, ScreenshotCaptured, save_to_disk};
    let Some(path) = std::env::var_os("PCG_ART_CAPTURE") else {
        return;
    };
    *frame += 1;
    if *frame == 35 {
        c.spawn(Screenshot::primary_window())
            .observe(save_to_disk(path))
            .observe(
                |_: On<ScreenshotCaptured>, mut exit: MessageWriter<AppExit>| {
                    exit.write(AppExit::Success);
                },
            );
    }
}
