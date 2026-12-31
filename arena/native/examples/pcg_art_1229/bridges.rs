use super::Room;
use bevy::prelude::*;
use serde::Deserialize;

#[derive(Deserialize)]
pub(super) struct Link {
    points: Vec<Point>,
}

#[derive(Deserialize)]
struct Point {
    x: f32,
    y: f32,
}

const HALF_WIDTH: f32 = 0.84;

impl Link {
    /// Editor Y is world Z. Subtract every crossed floor, including intermediate rooms.
    pub(super) fn spans(&self, rooms: &[Room]) -> Vec<(Vec2, Vec2)> {
        let mut result = Vec::new();
        for pair in self.points.windows(2) {
            let start = Vec2::new(pair[0].x, pair[0].y);
            let delta = Vec2::new(pair[1].x, pair[1].y) - start;
            let Some(dir) = delta.try_normalize() else {
                continue;
            };
            let mut gaps = vec![(0_f32, delta.length())];
            for room in rooms {
                // Sweep the full deck cross-section against the room's square.
                let center = Vec2::new(room.x, room.z) - start;
                let half = room.side() as f32 * 0.5;
                let normal = dir.perp();
                if center.dot(normal).abs() >= half * normal.abs().element_sum() + HALF_WIDTH {
                    continue;
                }
                let extent = Vec2::splat(half) + normal.abs() * HALF_WIDTH;
                let mut enter = f32::NEG_INFINITY;
                let mut exit = f32::INFINITY;
                for axis in 0..2 {
                    if dir[axis] == 0. {
                        continue;
                    }
                    let a = (center[axis] - extent[axis]) / dir[axis];
                    let b = (center[axis] + extent[axis]) / dir[axis];
                    enter = enter.max(a.min(b));
                    exit = exit.min(a.max(b));
                }
                gaps = gaps
                    .into_iter()
                    .flat_map(|(a, b)| [(a, b.min(enter)), (a.max(exit), b)])
                    .filter(|(a, b)| b - a > 0.001)
                    .collect();
            }
            result.extend(
                gaps.into_iter()
                    .map(|(a, b)| (start + dir * a, start + dir * b)),
            );
        }
        result
    }
}

type Paint = Handle<StandardMaterial>;
pub(super) struct Gallery {
    cube: Handle<Mesh>,
    oak: Paint,
    blue: Paint,
    brass: Paint,
    glass: Paint,
}

impl Gallery {
    pub(super) fn new(meshes: &mut Assets<Mesh>, materials: &mut Assets<StandardMaterial>) -> Self {
        Self {
            cube: meshes.add(Cuboid::default()),
            oak: materials.add(Color::srgb_u8(146, 87, 61)),
            blue: materials.add(Color::srgb_u8(47, 81, 91)),
            brass: materials.add(Color::srgb_u8(202, 145, 67)),
            glass: materials.add(StandardMaterial {
                emissive: LinearRgba::rgb(18., 9., 2.5),
                ..default()
            }),
        }
    }

    fn block(&self, c: &mut Commands, paint: &Paint, pose: Transform, size: Vec3) {
        c.spawn((
            Mesh3d(self.cube.clone()),
            MeshMaterial3d(paint.clone()),
            pose.with_scale(size),
        ));
    }

    pub(super) fn lamp(&self, c: &mut Commands, base: Vec3) {
        for (y, w, h, paint) in [
            (0.66, 0.095, 1.32, &self.blue),
            (1.32, 0.26, 0.07, &self.brass),
            (1.51, 0.19, 0.31, &self.glass),
            (1.7, 0.28, 0.07, &self.brass),
            (1.78, 0.135, 0.09, &self.blue),
        ] {
            self.block(
                c,
                paint,
                Transform::from_translation(base + Vec3::Y * y),
                Vec3::new(w, h, w),
            );
        }
        c.spawn((
            PointLight {
                color: Color::srgb_u8(255, 185, 103),
                intensity: 1050.,
                range: 6.,
                ..default()
            },
            Transform::from_translation(base + Vec3::Y * 1.51),
        ));
    }

    pub(super) fn bridge(&self, c: &mut Commands, a: Vec2, b: Vec2) {
        let len = a.distance(b);
        let mid = (a + b) * 0.5;
        let rot = Quat::from_rotation_y((a.y - b.y).atan2(b.x - a.x));
        let pose = |x, y, z| {
            Transform::from_translation(Vec3::new(mid.x, 0., mid.y) + rot * Vec3::new(x, y, z))
                .with_rotation(rot)
        };
        let boards = (len / 0.32).ceil() as usize;
        let pitch = len / boards as f32;
        for i in 0..boards {
            self.block(
                c,
                &self.oak,
                pose((i as f32 + 0.5) * pitch - len / 2., -0.08, 0.),
                Vec3::new(pitch * 0.98, 0.16, HALF_WIDTH * 2.),
            );
        }
        for s in [-1., 1.] {
            let z = s * (HALF_WIDTH - 0.09);
            for (y, h, w, paint) in [
                (-0.11, 0.24, 0.19, &self.blue),
                (0.45, 0.04, 0.05, &self.brass),
                (0.87, 0.095, 0.1, &self.blue),
                (0.93, 0.03, 0.12, &self.brass),
            ] {
                self.block(c, paint, pose(0., y, z), Vec3::new(len, h, w));
            }
            let bays = len.ceil() as usize;
            for i in 0..=bays {
                let x = (i as f32 / bays as f32 - 0.5) * (len - 0.16).max(0.);
                self.block(c, &self.blue, pose(x, 0.45, z), Vec3::new(0.11, 0.9, 0.11));
            }
            if len >= 0.4 {
                self.lamp(c, pose(s * (len * 0.5 - 0.16), 0., z).translation);
            }
        }
    }
}

#[test]
fn mixed_rooms_and_turns_leave_only_open_spans() {
    let layout: super::Layout = serde_json::from_str(
        r#"{
      "rooms":[{"x":0,"z":0,"half":3,"fittings":[]},{"x":8,"z":0,"half":2,"fittings":[]},
               {"x":8,"z":8,"half":3,"fittings":[]}],
      "links":[{"points":[{"x":8,"y":8},{"x":8,"y":0},{"x":8,"y":0},{"x":0,"y":0}]}]
    }"#,
    )
    .unwrap();
    assert_eq!(
        layout.links[0].spans(&layout.rooms),
        vec![
            (Vec2::new(8., 5.), Vec2::new(8., 2.)),
            (Vec2::new(6., 0.), Vec2::new(3., 0.))
        ]
    );
}
