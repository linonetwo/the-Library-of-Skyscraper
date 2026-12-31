//! Gallery fittings in metres. Build one ModuleKit per world and reuse it.
//! Origin = footprint centre at floor level; +Y up, +Z front. See example pcg_art_1229.
use bevy::prelude::*;
use std::collections::BTreeMap;
use std::f32::consts::FRAC_PI_2;

mod models;

#[cfg(test)]
mod tests {
    use super::*;
    use bevy::mesh::VertexAttributeValues;

    #[test]
    fn geometry_fits_reservations() {
        let mut meshes = Assets::default();
        let kit = ModuleKit::new(&mut meshes, &mut Assets::default());
        for (kind, parts) in kit.0 {
            let half = kind.footprint() * 0.5 + Vec2::splat(0.0001);
            assert!(!parts.is_empty());
            for (mesh, _) in parts {
                let mesh = meshes.get(&mesh.0).unwrap();
                let Some(VertexAttributeValues::Float32x3(vertices)) =
                    mesh.attribute(Mesh::ATTRIBUTE_POSITION)
                else {
                    panic!("missing positions")
                };
                for &[x, y, z] in vertices {
                    assert!(
                        x.abs() <= half.x && z.abs() <= half.y && (0.0..=3.35).contains(&y),
                        "{kind:?}: {x}, {y}, {z}"
                    );
                }
            }
        }
    }

    #[test]
    fn instances_share_meshes_but_own_lights() {
        let kit = ModuleKit::new(&mut Assets::default(), &mut Assets::default());
        let mut world = World::new();
        let mut spawn = |lit| {
            kit.spawn_module(
                &mut world.commands(),
                Module::WritingDesk,
                Transform::default(),
                lit,
            )
        };
        let a = spawn(true);
        let b = spawn(false);
        world.flush();
        let ids = |root| {
            world
                .get::<Children>(root)
                .unwrap()
                .iter()
                .filter_map(|e| world.get::<Mesh3d>(e).map(|m| m.0.id()))
                .collect::<Vec<_>>()
        };
        assert_eq!(ids(a), ids(b));
        assert_eq!(world.query::<&PointLight>().iter(&world).count(), 1);
        world.despawn(a);
        assert_eq!(world.query::<&PointLight>().iter(&world).count(), 0);
        assert!(world.get::<Module>(b).is_some());
    }
}

#[derive(Component, Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Module {
    Archive,
    WritingDesk,
    Settle,
    SteamWall,
}

impl Module {
    /// Reservation in local X/Z, including trim but not approach clearance.
    pub fn footprint(self) -> Vec2 {
        match self {
            Self::Archive | Self::SteamWall => Vec2::new(2., 0.6),
            Self::WritingDesk => Vec2::new(1.6, 0.8),
            Self::Settle => Vec2::new(1.6, 0.8),
        }
    }
}

type Part = (Mesh3d, MeshMaterial3d<StandardMaterial>);

#[derive(Resource)]
pub struct ModuleKit(BTreeMap<Module, Vec<Part>>);

impl ModuleKit {
    pub fn new(meshes: &mut Assets<Mesh>, materials: &mut Assets<StandardMaterial>) -> Self {
        let mut palette = BTreeMap::new();
        let mut modules = BTreeMap::new();
        for kind in [
            Module::Archive,
            Module::WritingDesk,
            Module::Settle,
            Module::SteamWall,
        ] {
            let mut model = Model::default();
            match kind {
                Module::Archive => model.archive(),
                Module::WritingDesk => model.desk(),
                Module::Settle => model.settle(),
                Module::SteamWall => model.steam(),
            }
            let mut parts = Vec::new();
            for (finish, mesh) in model.0 {
                let material = palette
                    .entry(finish)
                    .or_insert_with(|| materials.add(finish.material()));
                parts.push((Mesh3d(meshes.add(mesh)), MeshMaterial3d(material.clone())));
            }
            modules.insert(kind, parts);
        }
        Self(modules)
    }

    /// Pass false to keep the luminous shade but omit the desk's local light.
    pub fn spawn_module(
        &self,
        commands: &mut Commands,
        kind: Module,
        pose: Transform,
        lit: bool,
    ) -> Entity {
        let mut root = commands.spawn((kind, pose, Visibility::default()));
        root.with_children(|children| {
            for part in &self.0[&kind] {
                children.spawn(part.clone());
            }
            if lit && kind == Module::WritingDesk {
                children.spawn((
                    PointLight {
                        color: Color::srgb_u8(255, 190, 113),
                        intensity: 180.,
                        range: 3.5,
                        ..default()
                    },
                    Transform::from_translation(BULB),
                ));
            }
        });
        root.id()
    }
}

const BULB: Vec3 = Vec3::new(-0.48, 1.21, -0.11);

#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Finish {
    Oak,
    Walnut,
    Slate,
    Brass,
    Copper,
    Wine,
    Jade,
    Linen,
    Glow,
}

impl Finish {
    fn material(self) -> StandardMaterial {
        use Finish::*;
        let hex = match self {
            Oak => "995836",
            Walnut => "492932",
            Slate => "2f515b",
            Brass => "cf9348",
            Copper => "b95f39",
            Wine => "943649",
            Jade => "297772",
            Linen => "e8d2a4",
            Glow => "ffdd8b",
        };
        let metal = matches!(self, Brass | Copper);
        StandardMaterial {
            base_color: Srgba::hex(hex).unwrap().into(),
            metallic: if metal { 0.58 } else { 0. },
            perceptual_roughness: if metal { 0.34 } else { 0.79 },
            emissive: if self == Glow {
                LinearRgba::rgb(12., 6., 1.8)
            } else {
                LinearRgba::BLACK
            },
            ..default()
        }
    }
}

#[derive(Default)]
struct Model(BTreeMap<Finish, Mesh>);

impl Model {
    fn part(&mut self, f: Finish, mesh: impl Into<Mesh>, p: [f32; 3], rotation: Quat) {
        let mesh = mesh
            .into()
            .transformed_by(Transform::from_translation(p.into()).with_rotation(rotation));
        if let Some(batch) = self.0.get_mut(&f) {
            batch.merge(&mesh).expect("indexed triangle primitives");
        } else {
            self.0.insert(f, mesh);
        }
    }
    fn block(&mut self, f: Finish, p: [f32; 3], [w, h, d]: [f32; 3]) {
        self.part(f, Cuboid::new(w, h, d), p, Quat::IDENTITY);
    }
    fn rod(&mut self, f: Finish, p: [f32; 3], r: f32, length: f32, axis: Vec3) {
        self.part(
            f,
            Cylinder::new(r, length),
            p,
            Quat::from_rotation_arc(Vec3::Y, axis),
        );
    }
    fn ring(&mut self, f: Finish, p: [f32; 3], radius: f32, wire: f32) {
        self.part(
            f,
            Torus::new(radius - wire, radius + wire),
            p,
            Quat::from_rotation_x(FRAC_PI_2),
        );
    }
}
