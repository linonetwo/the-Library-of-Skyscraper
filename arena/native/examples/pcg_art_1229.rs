//! cargo run --example pcg_art_1229
//! Set PCG_ART_CAPTURE=/tmp/pcg-art.png to save one frame and exit.
//! ARENA_LAYOUT_FILE=layout.json replaces the demo. Room half-width in metres defaults to 3.
//! `{"rooms":[{"x":0,"z":0,"fittings":[{"kind":"WritingDesk","x":-1.65,"z":1.85,"lit":true}]}]}`
use arena_native::pcg_art_1229::{Module, Module::*, ModuleKit};
use bevy::{camera::ScalingMode, core_pipeline::tonemapping::Tonemapping, prelude::*};
use serde::Deserialize;

#[path = "pcg_art_1229/bridges.rs"]
mod bridges;

#[derive(Resource, Deserialize)]
struct Layout {
    rooms: Vec<Room>,
    #[serde(default)]
    links: Vec<bridges::Link>,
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
    #[serde(rename = "widthScale")]
    width_scale: Option<f32>,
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
        Transform::from_xyz(self.x + f.x, 0., self.z + f.z).with_scale(Vec3::new(
            f.width_scale.unwrap_or(1.),
            1.,
            1.,
        ))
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
            width_scale: None,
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
    }
    let gallery = bridges::Gallery::new(&mut meshes, &mut materials);
    if let Some(layout) = &layout {
        for link in &layout.links {
            for (a, b) in link.spans(rooms) {
                for p in [a, b] {
                    let corner = Vec3::new(p.x, 0., p.y);
                    lo = lo.min(corner);
                    hi = hi.max(corner);
                }
                gallery.bridge(&mut c, a, b);
            }
        }
    } else {
        gallery.lamp(&mut c, Vec3::new(0., 0., 0.5));
    }
    // One soft sky fill; all local lights belong to desks or lanterns.
    c.spawn((
        DirectionalLight {
            color: Color::srgb_u8(180, 205, 255),
            illuminance: 24.,
            shadows_enabled: true,
            ..default()
        },
        Transform::from_xyz(0.55, 1., 0.8).looking_at(Vec3::ZERO, Vec3::Y),
    ));
    let focus = (lo + hi) * 0.5 + Vec3::Y * 1.2;
    let span = hi - lo;
    let camera = Transform::from_translation(
        focus + Vec3::new(10., 8.16497, 10.).normalize() * (18. + span.length()),
    )
    .looking_at(focus, Vec3::Y);
    let bounds = span + Vec3::Y * 2.8;
    let height = (camera.up().abs().dot(bounds)).max(camera.right().abs().dot(bounds) / 1.6) * 1.06;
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
        camera,
    ));
}

#[test]
fn editor_offsets_are_local() {
    let layout:Layout = serde_json::from_str(r#"{"rooms":[{"x":0,"z":0,"fittings":[]},{"x":6,"z":-6,"fittings":[{"kind":"WritingDesk","x":-1.65,"z":1.85,"lit":true}]}]}"#).unwrap();
    let room = &layout.rooms[1];
    let f = &room.fittings[0];
    assert_eq!(f.kind, WritingDesk);
    assert!(f.lit);
    assert_eq!(room.position(f).scale, Vec3::ONE);
    assert!(
        room.position(f)
            .translation
            .abs_diff_eq(Vec3::new(4.35, 0., -4.15), 0.0001)
    );
}

#[test]
fn narrow_fitting_scales_only_local_width() {
    let room: Room = serde_json::from_str(
        r#"{
        "x":8,"z":-8,"half":2,
        "fittings":[{"kind":"Archive","x":-0.97,"z":-1.58,"widthScale":0.66}]
    }"#,
    )
    .unwrap();
    let pose = room.position(&room.fittings[0]);
    assert_eq!(pose.scale, Vec3::new(0.66, 1., 1.));
    assert!(
        pose.translation
            .abs_diff_eq(Vec3::new(7.03, 0., -9.58), 0.0001)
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
