use super::{bridge, floor_at};
use bevy::{
    mesh::VertexAttributeValues,
    prelude::*,
    render::render_resource::{Extent3d, TextureDimension, TextureFormat},
};
use std::collections::BTreeMap;

#[derive(Clone, Copy, Eq, PartialEq, Ord, PartialOrd)]
enum Surface {
    Stone,
    Boards,
    Runner,
    Bridge,
}

fn surface(level: i32, x: i32, z: i32) -> Surface {
    if bridge(level, x, z) {
        Surface::Bridge
    } else if level == 0 && ((-1..1).contains(&x) || (4..6).contains(&z) && (-8..8).contains(&x))
        || level > 0 && ((-10..-8).contains(&z) || (8..10).contains(&z))
        || level == 1 && (-1..1).contains(&z) && (-12..12).contains(&x)
    {
        Surface::Runner
    } else if x < -15
        || x >= 15
        || z < -12
        || z >= 12
        || level == 0 && (-6..6).contains(&x) && (-8..12).contains(&z)
    {
        Surface::Boards
    } else {
        Surface::Stone
    }
}

// One mesh, with top UVs in world X/Z order. The exposed edge uses a separate
// strip, not a copy of the floor pattern stretched over the riser.
pub struct Floor {
    pub slab: Handle<Mesh>,
    materials: BTreeMap<Tile, Handle<StandardMaterial>>,
}

#[derive(Clone, Copy, Eq, PartialEq, Ord, PartialOrd)]
struct Tile {
    surface: Surface,
    trim: u8,
    variant: i32,
}

const N: i32 = 128;
const H: i32 = N + 16;
impl Floor {
    pub fn new(
        meshes: &mut Assets<Mesh>,
        images: &mut Assets<Image>,
        materials: &mut Assets<StandardMaterial>,
    ) -> Self {
        let mut mesh = Mesh::from(Cuboid::new(1., 0.2, 1.));
        let Some(VertexAttributeValues::Float32x3(vertices)) =
            mesh.attribute(Mesh::ATTRIBUTE_POSITION)
        else {
            unreachable!()
        };
        let Some(VertexAttributeValues::Float32x3(normals)) =
            mesh.attribute(Mesh::ATTRIBUTE_NORMAL)
        else {
            unreachable!()
        };
        let uv: Vec<_> = vertices
            .iter()
            .zip(normals)
            .map(|(&[x, y, z], normal)| {
                if normal[1] > 0.5 {
                    [x + 0.5, (0.5 + (z + 0.5) * (N - 1) as f32) / H as f32]
                } else {
                    [x + 0.5, (N as f32 + 8. - y * 70.) / H as f32]
                }
            })
            .collect();
        mesh.insert_attribute(Mesh::ATTRIBUTE_UV_0, uv);
        let mut cache = BTreeMap::new();
        for level in 0..3 {
            for x in -18..18 {
                for z in -15..15 {
                    if !floor_at(level, x, z) {
                        continue;
                    }
                    let tile = Tile::at(level, x, z);
                    cache.entry(tile).or_insert_with(|| {
                        materials.add(StandardMaterial {
                            base_color_texture: Some(images.add(tile.image())),
                            perceptual_roughness: if tile.surface == Surface::Runner {
                                0.94
                            } else {
                                0.74
                            },
                            ..default()
                        })
                    });
                }
            }
        }
        Self {
            slab: meshes.add(mesh),
            materials: cache,
        }
    }
    pub fn material(&self, level: i32, x: i32, z: i32) -> Handle<StandardMaterial> {
        self.materials[&Tile::at(level, x, z)].clone()
    }
}

impl Tile {
    fn at(level: i32, x: i32, z: i32) -> Self {
        let kind = surface(level, x, z);
        let mut trim = 0;
        for (i, (dx, dz)) in [(-1, 0), (1, 0), (0, -1), (0, 1)].into_iter().enumerate() {
            if !floor_at(level, x + dx, z + dz)
                || kind != Surface::Stone && surface(level, x + dx, z + dz) != kind
            {
                trim |= 1 << i;
            }
        }
        let variant = if trim == 0 {
            (x * 7 + z * 13 + x * z).rem_euclid(4)
        } else {
            0
        };
        Self {
            surface: kind,
            trim,
            variant,
        }
    }
    // Albedo only. The wear changes pigment, never light direction or occlusion.
    fn pixel(self, x: i32, z: i32) -> [u8; 4] {
        if z >= N {
            return if (N + 4..N + 6).contains(&z) {
                [181, 132, 69, 255]
            } else {
                [66, 82, 87, 255]
            };
        }
        let speck = noise(x, z, self.variant);
        let wear = noise(x / 5, z / 5, self.variant);
        let mut edge = N;
        let mut along = 0;
        for (i, d) in [x, N - 1 - x, z, N - 1 - z].into_iter().enumerate() {
            if self.trim & (1 << i) != 0 && d < edge {
                edge = d;
                along = if i < 2 { z } else { x };
            }
        }
        let (rgb, pattern) = if edge < 15 {
            let diamond = (along % 32 - 16).abs() + (edge - 7).abs();
            if matches!(edge, 2..=4 | 11 | 13) || diamond == 3 || diamond == 0 {
                ([208, 160, 85], wear / 2 + speck / 3)
            } else {
                ([56, 62, 62], wear / 4)
            }
        } else {
            match self.surface {
                Surface::Stone => {
                    let joint = z % 64 == 0 || (x + 64 * (z / 64)) % 128 == 0;
                    (
                        [207, 187, 163],
                        if joint {
                            -54 + wear / 2
                        } else {
                            wear / 7 + noise(x / 18, z / 13, self.variant) / 6
                        },
                    )
                }
                Surface::Boards | Surface::Bridge => {
                    let (u, v) = if self.surface == Surface::Bridge {
                        (z, x)
                    } else {
                        (x, z)
                    };
                    let row = v / 32;
                    let seam = (u + row * 41) % 128;
                    let grain = noise(u / 24, v + ((u / 16 + row) % 3), self.variant);
                    let tone = if v % 32 == 0 || seam == 0 {
                        -51 + wear / 3
                    } else {
                        grain / 5 + noise(row, 4, self.variant) / 4
                    };
                    ([159, 105, 71], tone)
                }
                Surface::Runner => {
                    let diamond = (x % 64 - 32).abs() + (z % 64 - 32).abs();
                    let weave = if (x + z) % 4 < 2 { 2 } else { -2 };
                    (
                        [41, 105, 107],
                        weave
                            + wear / 8
                            + if matches!(diamond, 5 | 19 | 20 | 24 | 39 | 43) {
                                18
                            } else {
                                0
                            },
                    )
                }
            }
        };
        let tone = pattern + speck / 7;
        let value = |v: i32| (v + tone).clamp(0, 255) as u8;
        [value(rgb[0]), value(rgb[1]), value(rgb[2]), 255]
    }
    fn image(self) -> Image {
        let mut pixels = Vec::with_capacity((N * H * 4) as usize);
        for z in 0..H {
            for x in 0..N {
                pixels.extend(self.pixel(x, z));
            }
        }
        Image::new(
            Extent3d {
                width: N as u32,
                height: H as u32,
                ..default()
            },
            TextureDimension::D2,
            pixels,
            TextureFormat::Rgba8UnormSrgb,
            default(),
        )
    }
}

fn noise(x: i32, z: i32, seed: i32) -> i32 {
    let n = (x + z * 173 + seed * 24317) as u32;
    let n = n.wrapping_mul(0x9e37_79b1);
    (((n ^ (n >> 14)).wrapping_mul(0x85eb_ca6b)) >> 25) as i32 - 64
}

#[test]
fn runner_is_open_at_crossings() {
    assert_eq!(Tile::at(0, 0, 4).trim, 0);
    assert_eq!(Tile::at(0, 4, 4).trim, 4);
    assert_eq!(Tile::at(1, 0, 0).trim, 8);
}

#[test]
fn shared_material_budget() {
    let mut tiles = std::collections::BTreeSet::new();
    for level in 0..3 {
        for x in -18..18 {
            for z in -15..15 {
                if floor_at(level, x, z) {
                    tiles.insert(Tile::at(level, x, z));
                }
            }
        }
    }
    let bytes = tiles.len() * N as usize * H as usize * 4;
    assert!(bytes <= 4 * 1024 * 1024, "{bytes} bytes of floor albedo");
    println!("{} shared floor textures, {bytes} bytes", tiles.len());
}
