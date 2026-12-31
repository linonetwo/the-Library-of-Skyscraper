use super::{Playback, track::Point};
use arena_native::pcg_art_1229::{Module, ModuleKit};
use bevy::{camera::ScalingMode, core_pipeline::tonemapping::Tonemapping, prelude::*};
use std::f32::consts::FRAC_PI_2;

pub fn world(p: Point) -> Vec3 {
    Vec3::new(p.x, 0., p.y)
}
pub fn view() -> Transform {
    Transform::from_xyz(10., 8.16497, 10.).looking_at(Vec3::ZERO, Vec3::Y)
}

pub fn setup(
    mut commands: Commands,
    play: Res<Playback>,
    mut meshes: ResMut<Assets<Mesh>>,
    mut materials: ResMut<Assets<StandardMaterial>>,
) {
    let mut camera = view();
    if let Some(s) = play.track.sample(play.track.start as f32) {
        camera.translation += (world(s.actor) + world(s.target)) * 0.5 + Vec3::Y * 0.73;
    }
    commands.spawn((
        Camera3d::default(),
        camera,
        bevy::camera::Exposure { ev100: 2.25 },
        Tonemapping::Reinhard,
        Projection::Orthographic(OrthographicProjection {
            scaling_mode: ScalingMode::FixedVertical {
                viewport_height: 4.05,
            },
            ..OrthographicProjection::default_3d()
        }),
    ));

    let kit = ModuleKit::new(&mut meshes, &mut materials);
    let half = play.track.half;
    let tile = meshes.add(Cuboid::new(0.995, 0.15, 0.995));
    let palette = ["55463d", "5c4b42", "605043", "4c423b"]
        .map(|c| materials.add(Color::from(Srgba::hex(c).unwrap())));
    let n = half.floor() as i32;
    for i in -n..=n {
        for j in -n..=n {
            let color = (i * 7 + j * 3 + i * j).rem_euclid(4);
            commands.spawn((
                Mesh3d(tile.clone()),
                MeshMaterial3d(palette[color as usize].clone()),
                Transform::from_xyz(i as f32, -0.075, j as f32),
            ));
        }
    }
    for wall in [0., FRAC_PI_2] {
        let rotate = Quat::from_rotation_y(wall);
        for x in [-2., 0., 2.] {
            kit.spawn_module(
                &mut commands,
                Module::Archive,
                Transform::from_translation(rotate * Vec3::new(x, 0., 0.38 - half))
                    .with_rotation(rotate),
                true,
            );
        }
    }
    let desk = Vec3::new(1.82, 0., 0.45 - half);
    kit.spawn_module(
        &mut commands,
        Module::WritingDesk,
        Transform::from_translation(desk + Vec3::Z * 0.98),
        true,
    );
    kit.spawn_module(
        &mut commands,
        Module::Settle,
        Transform::from_xyz(1.32 - half, 0., 1.64).with_rotation(Quat::from_rotation_y(FRAC_PI_2)),
        true,
    );

    let metal = materials.add(StandardMaterial {
        base_color: Color::srgb_u8(164, 104, 54),
        metallic: 0.68,
        perceptual_roughness: 0.38,
        ..default()
    });
    let glass = materials.add(StandardMaterial {
        base_color: Color::srgb_u8(255, 211, 145),
        emissive: LinearRgba::rgb(6., 3.2, 1.2),
        ..default()
    });
    let bulb = meshes.add(Cylinder::new(0.103, 0.23));
    let cap = meshes.add(Cylinder::new(0.143, 0.035));
    let stem = meshes.add(Cylinder::new(0.014, 2.));
    let rib = meshes.add(Cylinder::new(0.009, 0.24));
    for (x, y, z, cool) in [
        (-2.42, 1.92, 0.34, false),
        (0.85, 2.11, -2.05, false),
        (-1.34, 2.36, -2.49, true),
    ] {
        let at = Vec3::new(x, y, z);
        commands.spawn((
            PointLight {
                color: if cool {
                    Color::srgb_u8(178, 214, 255)
                } else {
                    Color::srgb_u8(255, 204, 150)
                },
                intensity: if cool { 1540. } else { 1100. },
                range: 7.,
                radius: 0.15,
                shadows_enabled: !cool,
                ..default()
            },
            Transform::from_translation(at),
        ));
        let mut part = |shape: &Handle<Mesh>, material: &Handle<StandardMaterial>, offset: Vec3| {
            commands.spawn((
                Mesh3d(shape.clone()),
                MeshMaterial3d(material.clone()),
                Transform::from_translation(at + offset),
                bevy::light::NotShadowCaster,
            ));
        };
        part(&bulb, &glass, Vec3::ZERO);
        part(&stem, &metal, Vec3::Y * 1.12);
        for sign in [-1., 1.] {
            part(&cap, &metal, Vec3::Y * 0.126 * sign);
            part(&rib, &metal, Vec3::X * 0.106 * sign);
            part(&rib, &metal, Vec3::Z * 0.106 * sign);
        }
    }
    for side in [-1., 1.] {
        for d in [1.45, 1.49] {
            for angle in [0., FRAC_PI_2] {
                let turn = Quat::from_rotation_y(angle);
                commands.spawn((
                    Mesh3d(meshes.add(Cuboid::new(0.014, 0.002, 2. * d))),
                    MeshMaterial3d(metal.clone()),
                    Transform::from_translation(turn * Vec3::new(side * d, 0.001, 0.))
                        .with_rotation(turn),
                ));
            }
        }
    }
}
