//! cargo run --example grand_atrium
//! ATRIUM_CLOSE=1 cuts above the ground floor. ATRIUM_CAPTURE=/path/view.png saves and exits.
//! ATRIUM_PLAY=1 enables WASD, arrow keys, C (cape), X (cutaway), R (reset), T (walkthrough).
use arena_native::pcg_art_1229::{Module, ModuleKit};
use bevy::{camera::ScalingMode, core_pipeline::tonemapping::Tonemapping, prelude::*};
use std::f32::consts::FRAC_PI_2;
#[path = "gallery/cel.rs"]
mod cel;
#[path = "grand_atrium/floor.rs"]
mod floor;
#[path = "grand_atrium/play.rs"]
mod play;

const STOREY: f32 = 5.;
const VIEW: Vec3 = Vec3::new(10., 8.16497, 10.);

fn main() {
    let mut app = App::new();
    if std::env::var("ATRIUM_PLAY").as_deref() == Ok("1") {
        play::install(&mut app);
    }
    app.add_plugins(DefaultPlugins.set(WindowPlugin {
        primary_window: Some(Window {
            title: "Arena · Atrium".into(),
            resolution: (1920, 1200).into(),
            ..default()
        }),
        ..default()
    }))
    .insert_resource(ClearColor(Color::srgb_u8(19, 25, 48)))
    .insert_resource(AmbientLight::NONE)
    .add_systems(Startup, setup)
    .add_systems(Update, capture)
    .run();
}

fn capture(mut c: Commands, mut frame: Local<u32>) {
    use bevy::render::view::screenshot::{Screenshot, ScreenshotCaptured, save_to_disk};
    let Some(path) = std::env::var_os("ATRIUM_CAPTURE") else {
        return;
    };
    *frame += 1;
    if *frame == 24 {
        c.spawn(Screenshot::primary_window())
            .observe(save_to_disk(path))
            .observe(
                |_: On<ScreenshotCaptured>, mut exit: MessageWriter<AppExit>| {
                    exit.write(AppExit::Success);
                },
            );
    }
}

#[derive(Clone, Copy)]
enum Finish {
    Paper,
    Ink,
    Deep,
    Brass,
    Oak,
    Cedar,
    Teal,
    Light,
}
use Finish::*;

struct Hall<'a, 'w, 's> {
    c: &'a mut Commands<'w, 's>,
    kit: ModuleKit,
    cube: Handle<Mesh>,
    paint: [Handle<StandardMaterial>; 8],
    flooring: floor::Floor,
    close: bool,
    playing: bool,
    blockers: play::Blockers,
}

fn setup(
    mut c: Commands,
    mut meshes: ResMut<Assets<Mesh>>,
    mut images: ResMut<Assets<Image>>,
    mut materials: ResMut<Assets<StandardMaterial>>,
    player: Option<Res<play::Walker>>,
) {
    let playing = player.is_some();
    let close = !playing && std::env::var("ATRIUM_CLOSE").as_deref() == Ok("1");
    let (focus, height) = if close {
        (Vec3::new(3.5, 1.1, 4.7), 8.)
    } else {
        (Vec3::new(0., 6.2, 0.), 36.5)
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
        Transform::from_translation(focus + VIEW * 5.).looking_at(focus, Vec3::Y),
    ));
    let paint = [
        "decdb4", "385468", "1c3242", "ce9349", "955838", "754039", "286664", "ffdf99",
    ]
    .map(|hex| {
        materials.add(StandardMaterial {
            base_color: Srgba::hex(hex).unwrap().into(),
            emissive: if hex == "ffdf99" {
                LinearRgba::rgb(22., 10., 2.)
            } else {
                LinearRgba::BLACK
            },
            ..default()
        })
    });
    let mut hall = Hall {
        close,
        playing,
        blockers: default(),
        c: &mut c,
        kit: ModuleKit::new(&mut meshes, &mut materials),
        cube: meshes.add(Cuboid::default()),
        flooring: floor::Floor::new(&mut meshes, &mut images, &mut materials),
        paint,
    };
    for level in 0..if close { 1 } else { 3 } {
        hall.floor(level);
        hall.furnish(level);
        if level < 2 {
            hall.stairs(level);
        }
        hall.vent(level);
    }
    if playing {
        hall.c.insert_resource(hall.blockers);
    }
}

// arena/server/src/atrium.rs in metres, translated by (-18,-15).
fn shaft(x: i32, z: i32) -> bool {
    (9..11).contains(&x) && (-12..-10).contains(&z)
}
fn stair_x(lower: i32) -> i32 {
    if lower == 0 { -15 } else { 12 }
}
fn bridge(level: i32, x: i32, z: i32) -> bool {
    level == 1 && (-8..8).contains(&x) && (-1..1).contains(&z)
}

// True structure, independent of the camera cut.
fn floor_at(level: i32, x: i32, z: i32) -> bool {
    if !(-18..18).contains(&x) || !(-15..15).contains(&z) {
        return false;
    }
    if level == 0 {
        return true;
    }
    let left = stair_x(level - 1);
    let stairs = (left..left + 3).contains(&x) && (-5..5).contains(&z);
    let well = (-8..8).contains(&x) && (-8..8).contains(&z);
    !shaft(x, z) && !stairs && (!well || bridge(level, x, z))
}

fn section(level: i32, x: i32, z: i32) -> bool {
    match level {
        0 => true,
        1 => z < 8,
        // Expose the west flight from above and section the camera-facing east wall.
        _ => z < -5 || (z < 6 && (x < -16 || (10..15).contains(&x))),
    }
}

fn shown(p: Vec3, playing: bool) -> bool {
    let level = (p.y / STOREY) as i32;
    let (x, z) = (p.x.floor() as i32, p.z.floor() as i32);
    floor_at(level, x, z) && (playing || section(level, x, z))
}

#[test]
fn atrium_and_crossings() {
    for (level, count) in [(0, 1080), (1, 822), (2, 790)] {
        let tiles = (-18..18).flat_map(|x| (-15..15).map(move |z| (x, z)));
        assert_eq!(tiles.filter(|&(x, z)| floor_at(level, x, z)).count(), count);
    }
    for level in 1..=2 {
        for x in -8..8 {
            for z in -8..8 {
                assert_eq!(floor_at(level, x, z), level == 1 && (z == -1 || z == 0));
            }
        }
        assert!(!floor_at(level, 9, -12));
        let left = stair_x(level - 1);
        for x in left..left + 3 {
            assert!(floor_at(level - 1, x, -6) && floor_at(level, x, 5));
            for z in -5..5 {
                assert!(!floor_at(level, x, z));
            }
        }
    }
}

impl Hall<'_, '_, '_> {
    fn fitting(&mut self, kind: Module, p: Vec3, angle: f32) {
        if !shown(p, self.playing) {
            return;
        }
        let root = self.kit.spawn_module(
            self.c,
            kind,
            Transform::from_translation(p).with_rotation(Quat::from_rotation_y(angle)),
            true,
        );
        if kind == Module::WritingDesk {
            self.books(root, Vec3::new(0.59, 0.78, -0.08));
        }
        if kind == Module::Archive && angle == std::f32::consts::PI {
            // The rear of the stack faces the outer walkway, away from its lamps.
            // Project beyond the handrail so the same fixture lights both outward faces.
            self.fixture(root, Brass, Vec3::new(0., 2.22, -0.63), [0.08, 0.09, 0.86]);
            self.fixture(root, Teal, Vec3::new(0., 2.13, -1.), [0.52, 0.11, 0.31]);
            self.fixture(root, Light, Vec3::new(0., 1.98, -1.), [0.43, 0.2, 0.22]);
            self.fixture(root, Brass, Vec3::new(0., 1.86, -1.), [0.47, 0.04, 0.26]);
            self.c.spawn((
                ChildOf(root),
                PointLight {
                    color: Color::srgb_u8(255, 208, 154),
                    intensity: 740.,
                    range: 5.,
                    ..default()
                },
                Transform::from_xyz(0., 1.98, -1.),
            ));
        }
        if self.playing {
            let extent = kind.footprint() * 0.5;
            // Only quarter-turn placements exchange width and depth. In particular
            // the stacks facing inward from the outer aisle have a half turn.
            let extent = if angle.sin().abs() < 0.5 {
                extent
            } else {
                Vec2::new(extent.y, extent.x)
            };
            self.blockers.add(p, extent);
            let height = match kind {
                Module::Archive | Module::SteamWall => 2.5,
                Module::WritingDesk => 1.35,
                Module::Settle => 1.12,
            };
            self.c
                .entity(root)
                .insert(play::Cut::upright(p, extent, height));
        }
    }
    fn books(&mut self, root: Entity, base: Vec3) {
        for (i, cover) in [Cedar, Teal, Ink].into_iter().enumerate() {
            let turn = Quat::from_rotation_y([0.13, -0.17, 0.07][i]);
            let p = base + Vec3::Y * (i as f32 * 0.059 + 0.0295);
            self.child(root, cover, p, [0.256, 0.059, 0.326], turn);
            self.child(
                root,
                Paper,
                p + turn * Vec3::X * 0.01,
                [0.244, 0.038, 0.328],
                turn,
            );
            self.child(
                root,
                Brass,
                p + turn * Vec3::new(-0.128, 0., 0.08),
                [0.005, 0.054, 0.015],
                turn,
            );
        }
    }
    fn end_table(&mut self, base: Vec3) {
        if !shown(base, self.playing) {
            return;
        }
        let mut root = self
            .c
            .spawn((Transform::from_translation(base), Visibility::default()));
        if self.playing {
            let half = Vec2::splat(0.35);
            self.blockers.add(base, half);
            root.insert(play::Cut::upright(base, half, 0.8));
        }
        let id = root.id();
        for (h, d, w, f) in [
            (0.28, 0.56, 0.59, Cedar),
            (0.075, 0.03, 0.61, Brass),
            (0.565, 0.07, 0.7, Oak),
        ] {
            self.child(id, f, Vec3::Y * h, [w, d, w], Quat::IDENTITY);
        }
        for y in [0.21, 0.42] {
            self.child(
                id,
                Oak,
                Vec3::new(0., y, 0.3),
                [0.52, 0.17, 0.035],
                Quat::IDENTITY,
            );
            self.child(
                id,
                Brass,
                Vec3::new(0., y, 0.33),
                [0.13, 0.036, 0.035],
                Quat::IDENTITY,
            );
        }
        self.books(id, Vec3::new(-0.06, 0.6, 0.01));
    }
    fn lantern(&mut self, p: Vec3) {
        if !shown(p, self.playing) {
            return;
        }
        let cool = p.z > 4. && p.z < 10. || p.z == -7.;
        let extension = if cool { 1.35 } else { 0.65 };
        let shadow = if self.close {
            p.x.abs() < 7. && p.z > 0. && p.z < 10.
        } else {
            p.z == -0.88 || (p.x.abs() < 6. && p.z == 1.4)
        };
        let root = self
            .c
            .spawn((Transform::from_translation(p), Visibility::default()))
            .id();
        if self.playing {
            self.blockers.add(p, Vec2::splat(0.2));
            self.c
                .entity(root)
                .insert(play::Cut::upright(p, Vec2::splat(0.25), 3.1 + extension));
        }
        for (h, w, d, f) in [
            (0.1, 0.42, 0.2, Deep),
            (0.25, 0.26, 0.12, Brass),
            (1.15, 0.13, 1.8, Teal),
            (2., 0.47, 0.12, Brass),
            (2.36, 0.33, 0.6, Light),
            (2.72, 0.52, 0.12, Brass),
            (2.83, 0.32, 0.12, Deep),
            (2.98, 0.1, 0.2, Brass),
        ] {
            let (h, d) = if h == 1.15 {
                (h + extension / 2., d + extension)
            } else if h >= 2. {
                (h + extension, d)
            } else {
                (h, d)
            };
            self.fixture(root, f, Vec3::Y * h, [w, d, w]);
        }
        for x in [-0.17, 0.17] {
            for z in [-0.17, 0.17] {
                self.fixture(
                    root,
                    Deep,
                    Vec3::new(x, 2.36 + extension, z),
                    [0.03, 0.62, 0.03],
                );
            }
        }
        self.c.spawn((
            PointLight {
                color: if cool {
                    Color::srgb_u8(148, 199, 255)
                } else {
                    Color::srgb_u8(255, 193, 124)
                },
                intensity: if cool { 4400. } else { 2950. },
                range: 10.,
                shadows_enabled: shadow,
                ..default()
            },
            Transform::from_translation(p + Vec3::Y * (2.36 + extension)),
        ));
    }
    // The point represents the whole luminous volume, not a pinhole inside the cage.
    fn fixture(&mut self, root: Entity, f: Finish, p: Vec3, size: [f32; 3]) {
        self.c.spawn((
            ChildOf(root),
            Mesh3d(self.cube.clone()),
            MeshMaterial3d(self.paint[f as usize].clone()),
            Transform::from_translation(p).with_scale(size.into()),
            bevy::light::NotShadowCaster,
        ));
    }
    fn furnish(&mut self, level: i32) {
        use Module::*;
        let y = level as f32 * STOREY;
        let at = |x, z| Vec3::new(x, y, z);
        // Continuous rear stacks, with service panels every fourth bay.
        for i in 0..17 {
            self.fitting(
                if i % 4 == 0 { SteamWall } else { Archive },
                at(-16. + i as f32 * 2., -14.5),
                0.,
            );
        }
        for i in 0..[13, 10, 9][level as usize] {
            self.fitting(
                if i % 5 == 2 { SteamWall } else { Archive },
                at(-17.5, -12. + 2. * i as f32),
                FRAC_PI_2,
            );
        }
        for x in [-14., -7., 0., 7., 14.] {
            self.lantern(at(x, -12.4));
        }
        for z in [-7., 1., 5.5] {
            self.lantern(at(-15.6, z));
            self.lantern(at(16.5, z));
        }
        if level < 2 {
            for (x, z) in [
                (-14., -11.),
                (-10., 3.),
                (-10., -6.),
                (15., -11.),
                (16., -1.),
                (-3., -11.),
                (3., -11.),
            ] {
                let base = at(x, z);
                if !shown(base + Vec3::Y * STOREY, self.playing) {
                    continue;
                }
                let mut column = self
                    .c
                    .spawn((Transform::from_translation(base), Visibility::default()));
                if self.playing {
                    self.blockers.add(base, Vec2::splat(0.44));
                    column.insert(play::Cut::upright(base, Vec2::splat(0.46), 4.8));
                }
                let column = column.id();
                self.child(
                    column,
                    Deep,
                    Vec3::Y * 2.4,
                    [0.58, 4.8, 0.58],
                    Quat::IDENTITY,
                );
                for (h, w, thickness, f) in [
                    (0.25, 0.9, 0.48, Teal),
                    (0.54, 0.78, 0.1, Brass),
                    (4.15, 0.78, 0.1, Brass),
                    (4.44, 0.92, 0.48, Teal),
                ] {
                    self.child(column, f, Vec3::Y * h, [w, thickness, w], Quat::IDENTITY);
                }
            }
        }
        if level == 0 {
            for s in [-1., 1.] {
                for z in [-8., -2., 6., 12.] {
                    for x in [9., 11.] {
                        self.fitting(Archive, at(s * x, z), 0.);
                    }
                    if z != -2. {
                        self.lantern(at(s * 13.5, z + 0.6));
                    }
                }
                for z in [-4., 8.] {
                    self.fitting(Settle, at(s * 15.8, z), -s * FRAC_PI_2);
                }
                for z in [-6., 1., 11.] {
                    self.fitting(Archive, at(s * 3.5, z), 0.);
                    self.fitting(WritingDesk, at(s * 3.5, z + 1.6), 0.);
                    self.lantern(at(s * 5.1, z + 0.4));
                }
                self.fitting(SteamWall, at(s * 1.5, 1.), 0.);
                self.fitting(Settle, at(s * 1.8, 7.5), s * FRAC_PI_2);
                self.end_table(at(s * 1.8, 6.36));
                self.end_table(at(s * 4.87, 2.52));
                self.lantern(at(s * 5.6, 7.8));
                self.lantern(at(s * 8.5, -4.));
                self.lantern(at(s * 9.5, 3.5));
            }
            self.lantern(at(0., -3.));
            self.lantern(at(0., 13.8));
        } else {
            // The static section omits this promenade. Walking restores it on both balconies.
            if self.playing {
                for x in [-15., -9., -4., 2., 8., 14.] {
                    self.lantern(at(x, 11.));
                }
                if level == 2 {
                    self.lantern(at(10., 2.5));
                    self.lantern(at(11., -3.5));
                    self.fitting(Module::WritingDesk, at(9.7, 1.45), 0.);
                    self.fitting(Module::Settle, at(9.5, 8.8), 0.);
                    self.end_table(at(10.85, 8.8));
                }
                for x in [-12., -6., 0., 6., 12.] {
                    self.fitting(Archive, at(x, 14.45), std::f32::consts::PI);
                }
            }
            for x in [-10., -5., 0., 5., 11.] {
                self.lantern(at(x, -8.6));
            }
            self.lantern(at(-9., -2.));
            self.lantern(at(-10., 5.5));
            if level == 1 {
                for x in [-7.8, -3., 3., 7.8] {
                    self.lantern(at(x, -0.88));
                }
                self.lantern(at(10., 4.));
            }
            for s in [-1., 1.] {
                for row in [-9., -3.] {
                    self.fitting(
                        if row == -9. { SteamWall } else { Archive },
                        at(s * 16., row),
                        0.,
                    );
                }
            }
            if level == 1 {
                for x in [-8., -2., 2., 8.] {
                    self.fitting(WritingDesk, at(x, -10.), 0.);
                }
                self.fitting(Settle, at(-10., 7.), FRAC_PI_2);
            }
        }
    }
    fn part(&mut self, f: Finish, p: Vec3, size: Vec3, rot: Quat) {
        let mut entity = self.c.spawn((
            Mesh3d(self.cube.clone()),
            MeshMaterial3d(self.paint[f as usize].clone()),
            Transform::from_translation(p)
                .with_scale(size)
                .with_rotation(rot),
        ));
        if self.playing {
            entity.insert(play::Cut::new(p, rot, size));
        }
    }
    fn brick(&mut self, f: Finish, p: Vec3, size: [f32; 3]) {
        self.part(f, p, size.into(), Quat::IDENTITY);
    }
    fn floor(&mut self, level: i32) {
        let y = level as f32 * STOREY;
        for x in -18..18 {
            for z in -15..15 {
                if !floor_at(level, x, z) || (!self.playing && !section(level, x, z)) {
                    continue;
                }
                let p = Vec3::new(x as f32 + 0.5, y, z as f32 + 0.5);
                let center = p - Vec3::Y * 0.1;
                let mut tile = self.c.spawn((
                    Mesh3d(self.flooring.slab.clone()),
                    MeshMaterial3d(self.flooring.material(level, x, z)),
                    Transform::from_translation(center),
                ));
                if level == 0 {
                    continue;
                }
                if self.playing {
                    tile.insert(play::Cut::new(
                        center,
                        Quat::IDENTITY,
                        Vec3::new(1., 0.2, 1.),
                    ));
                }
                let tile = tile.id();
                for (dx, dz) in [(1, 0), (-1, 0), (0, 1), (0, -1)] {
                    if floor_at(level, x + dx, z + dz) || shaft(x + dx, z + dz) {
                        continue;
                    }
                    let edge = p + Vec3::new(dx as f32, 0., dz as f32) * 0.5;
                    let left = stair_x(level - 1);
                    let landing = dz == -1 && z == 5 && (left..left + 3).contains(&x);
                    self.rail(tile, edge - center, dx != 0, landing);
                }
            }
        }
    }

    fn child(&mut self, root: Entity, f: Finish, p: Vec3, size: [f32; 3], rot: Quat) {
        self.c.spawn((
            ChildOf(root),
            Mesh3d(self.cube.clone()),
            MeshMaterial3d(self.paint[f as usize].clone()),
            Transform::from_translation(p)
                .with_rotation(rot)
                .with_scale(size.into()),
        ));
    }

    fn rail(&mut self, tile: Entity, p: Vec3, along_z: bool, landing: bool) {
        let rot = Quat::from_rotation_y(if along_z { FRAC_PI_2 } else { 0. });
        for (h, width, depth, f) in [
            (-0.17, 0.32, 0.12, Deep),
            (-0.23, 0.045, 0.14, Brass),
            (0.42, 0.045, 0.045, Brass),
            (0.94, 0.1, 0.11, Teal),
            (1., 0.03, 0.13, Brass),
        ] {
            if h > 0. && landing {
                continue;
            }
            self.child(tile, f, p + Vec3::Y * h, [1., width, depth], rot);
        }
        if !landing {
            self.child(
                tile,
                Deep,
                p + Vec3::Y * 0.46,
                [0.085, 0.93, 0.085],
                Quat::IDENTITY,
            );
        }
    }

    fn vent(&mut self, level: i32) {
        let p = Vec3::new(10., level as f32 * STOREY, -11.);
        // Cut away the near casing faces and the cap above F2 to expose the screens.
        for s in [-1., 1.] {
            self.brick(Brass, p + Vec3::X * s * 1.05, [0.1, 0.12, 2.2]);
            self.brick(Brass, p + Vec3::Z * s * 1.05, [2., 0.12, 0.1]);
        }
        if level < 2 {
            self.brick(Teal, p + Vec3::new(-1.05, 2.5, 0.), [0.1, 5., 2.2]);
            self.brick(Teal, p + Vec3::new(0., 2.5, -1.05), [2., 5., 0.1]);
            self.brick(Brass, p + Vec3::new(1.05, 2.5, 1.05), [0.1, 5., 0.1]);
        }
        if level == 0 {
            return;
        }
        for i in -6..=6 {
            let offset = i as f32 * 0.15;
            let center = p - Vec3::Y * 0.1;
            if level == 1 {
                self.brick(Ink, center + Vec3::Z * offset, [2., 0.1, 0.04]);
                self.brick(Brass, center + Vec3::X * offset, [0.04, 0.12, 2.]);
            } else {
                self.part(
                    Ink,
                    center + Vec3::Z * offset,
                    Vec3::new(2., 0.18, 0.09),
                    Quat::from_rotation_x(0.21),
                );
            }
        }
    }

    fn stairs(&mut self, level: i32) {
        let foot = Vec3::new(stair_x(level) as f32 + 1.5, level as f32 * STOREY, -5.);
        for bay in 0..5 {
            let base = foot + Vec3::new(0., bay as f32, 2. * bay as f32);
            let mut group = self
                .c
                .spawn((Transform::from_translation(base), Visibility::default()));
            if self.playing {
                group.insert((
                    play::Flight(level),
                    play::Cut::upright(base + Vec3::Z, Vec2::new(1.5, 1.), 2.),
                ));
            }
            let root = group.id();
            for i in 0..5 {
                let p = Vec3::new(0., (i + 1) as f32 * 0.2, (i as f32 + 0.5) * 0.4);
                self.child(root, Oak, p - Vec3::Y * 0.1, [3., 0.2, 0.4], Quat::IDENTITY);
                self.child(
                    root,
                    Brass,
                    p - Vec3::Z * 0.17,
                    [3., 0.025, 0.055],
                    Quat::IDENTITY,
                );
            }
            for s in [-1., 1.] {
                let edge = Vec3::X * s * 1.43;
                for i in 0..if bay == 4 { 3 } else { 2 } {
                    self.child(
                        root,
                        Deep,
                        edge + Vec3::new(0., i as f32 * 0.5 + 0.45, i as f32),
                        [0.085, 1.1, 0.085],
                        Quat::IDENTITY,
                    );
                }
                for (h, w, f) in [(-0.11, 0.23, Deep), (1., 0.095, Brass)] {
                    self.child(
                        root,
                        f,
                        edge + Vec3::new(0., 0.5 + h, 1.),
                        [0.13, w, 5_f32.sqrt()],
                        Quat::from_rotation_x(-0.5_f32.atan()),
                    );
                }
            }
        }
    }
}
