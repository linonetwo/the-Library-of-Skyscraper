use super::{BULB, Finish::*, Model};
use bevy::prelude::*;

impl Model {
    pub(super) fn steam(&mut self) {
        self.block(Slate, [0., 1.2, -0.235], [2., 2.4, 0.12]);
        for y in [0.07, 2.33] {
            self.block(Walnut, [0., y, -0.145], [2., 0.14, 0.24]);
            self.block(Brass, [0., y, -0.02], [2., 0.025, 0.02]);
        }
        for x in [-0.9, 0.9] {
            self.block(Brass, [x, 1.2, -0.16], [0.045, 2.12, 0.04]);
        }
        // Pipe centres coincide at x = +/-1 for adjacent bays.
        for (y, r) in [(0.52, 0.092), (1.84, 0.067), (2.08, 0.04)] {
            self.rod(Copper, [0., y, -0.04], r, 2., Vec3::X);
            for x in [-0.89, -0.65, 0.65, 0.89] {
                self.rod(Brass, [x, y, -0.04], r + 0.024, 0.055, Vec3::X);
            }
        }
        for x in [-0.4, 0.4] {
            self.rod(Copper, [x, 1.18, -0.04], 0.075, 1.32, Vec3::Y);
            for y in [0.52, 1.84] {
                self.rod(Brass, [x, y, -0.04], 0.115, 0.215, Vec3::X);
            }
            for y in [0.75, 1.61] {
                self.rod(Brass, [x, y, -0.04], 0.103, 0.054, Vec3::Y);
            }
            self.rod(Brass, [x, 1.18, 0.067], 0.067, 0.24, Vec3::Z);
        }
        let dial = [-0.4, 1.18, 0.175];
        self.rod(Walnut, dial, 0.28, 0.11, Vec3::Z);
        self.rod(Linen, [-0.4, 1.18, 0.23], 0.254, 0.012, Vec3::Z);
        self.ring(Brass, [-0.4, 1.18, 0.23], 0.259, 0.023);
        for i in -5..=5 {
            let a = i as f32 * 0.43;
            self.part(
                Slate,
                Cuboid::new(0.014, 0.046, 0.008),
                [-0.4 - 0.195 * a.sin(), 1.18 + 0.195 * a.cos(), 0.238],
                Quat::from_rotation_z(a),
            );
        }
        self.part(
            Wine,
            Cuboid::new(0.024, 0.21, 0.01),
            [-0.35, 1.23, 0.25],
            Quat::from_rotation_z(-0.7854),
        );
        self.rod(Brass, [-0.4, 1.18, 0.26], 0.035, 0.045, Vec3::Z);
        let hub = [0.4, 1.18, 0.194];
        self.ring(Wine, hub, 0.266, 0.032);
        for i in 0..3 {
            self.part(
                Wine,
                Cuboid::new(0.033, 0.525, 0.035),
                hub,
                Quat::from_rotation_z(i as f32 * std::f32::consts::FRAC_PI_3),
            );
        }
        self.rod(Brass, hub, 0.065, 0.12, Vec3::Z);
    }

    pub(super) fn archive(&mut self) {
        self.block(Walnut, [0., 1.2, -0.21], [1.84, 2.4, 0.06]);
        for s in [-1., 1.] {
            let x = s * 0.89;
            self.block(Oak, [x, 1.2, 0.], [0.12, 2.4, 0.46]);
            self.block(Slate, [x, 1.24, 0.237], [0.085, 2.15, 0.03]);
            self.block(Brass, [x, 1.24, 0.255], [0.014, 2.15, 0.01]);
            for y in [0.18, 2.29] {
                self.block(Brass, [x, y, 0.], [0.16, 0.06, 0.53]);
            }
            self.block(Oak, [s * 0.41, 0.235, 0.18], [0.8, 0.25, 0.08]);
            self.block(Walnut, [s * 0.41, 0.235, 0.225], [0.7, 0.17, 0.02]);
            self.block(Brass, [s * 0.41, 0.235, 0.25], [0.15, 0.045, 0.04]);
        }
        for (y, w, h) in [(0.06, 1.98, 0.12), (2.37, 1.96, 0.1), (2.46, 2., 0.06)] {
            self.block(Oak, [0., y, 0.], [w, h, 0.56]);
            self.block(Brass, [0., y, 0.282], [w, 0.013, 0.006]);
        }
        self.block(Slate, [0., 2.37, 0.283], [0.38, 0.12, 0.02]);
        for i in -1..=1 {
            self.block(
                Brass,
                [i as f32 * 0.045, 2.37, 0.296],
                [0.018, 0.068, 0.006],
            );
        }
        for row in 0..5 {
            let y = 0.42 + row as f32 * 0.38;
            self.block(Oak, [0., y - 0.026, 0.], [1.68, 0.052, 0.46]);
            self.block(Brass, [0., y - 0.025, 0.231], [1.68, 0.009, 0.004]);
            for i in 0..20 {
                let n = i * 7 + row * 11 + i * row;
                let x = (i as f32 - 9.5) * 0.081;
                let h = 0.225 + (n % 6) as f32 * 0.017;
                let z = 0.15 + (n % 4) as f32 * 0.012;
                let cover = [Jade, Wine, Slate, Oak, Walnut, Wine, Jade, Slate, Linen][n % 9];
                self.block(cover, [x, y + h / 2., z - 0.135], [0.078, h, 0.27]);
                self.block(Linen, [x, y + h - 0.004, z - 0.14], [0.062, 0.01, 0.245]);
                for dy in [0.034, h - 0.045] {
                    self.block(Brass, [x, y + dy, z], [0.076, 0.012, 0.006]);
                }
            }
        }
    }

    fn legs(&mut self, height: f32) {
        for x in [-0.66, 0.66] {
            for z in [-0.29, 0.29] {
                self.block(Walnut, [x, height / 2., z], [0.09, height, 0.09]);
                for y in [0.035, height - 0.07] {
                    self.block(Brass, [x, y, z], [0.105, 0.055, 0.105]);
                }
            }
        }
    }

    pub(super) fn desk(&mut self) {
        self.legs(0.74);
        self.block(Oak, [0., 0.74, 0.], [1.58, 0.08, 0.78]);
        self.block(Brass, [0., 0.715, 0.], [1.59, 0.013, 0.79]);
        self.block(Jade, [0., 0.783, 0.04], [0.86, 0.008, 0.54]);
        for x in [-0.306, 0.306] {
            self.block(Walnut, [x, 0.62, 0.], [0.6, 0.16, 0.67]);
            self.block(Oak, [x, 0.62, 0.34], [0.55, 0.12, 0.025]);
            self.rod(Brass, [x, 0.62, 0.37], 0.034, 0.045, Vec3::Z);
        }
        for s in [-1., 1.] {
            let p = [s * 0.112, 0.809, 0.09];
            self.block(Wine, [p[0], 0.792, 0.09], [0.224, 0.01, 0.31]);
            self.block(Linen, p, [0.214, 0.03, 0.29]);
            for i in 0..6 {
                self.block(Oak, [p[0], 0.825, i as f32 * 0.026], [0.144, 0.002, 0.005]);
            }
        }
        for (y, r, h) in [(0.8, 0.115, 0.04), (0.84, 0.062, 0.05), (1.09, 0.018, 0.47)] {
            self.rod(Brass, [-0.48, y, -0.24], r, h, Vec3::Y);
        }
        self.rod(Brass, [-0.48, 1.32, -0.17], 0.02, 0.18, Vec3::Z);
        self.rod(Glow, BULB.to_array(), 0.107, 0.09, Vec3::Y);
        self.part(
            Jade,
            ConicalFrustum {
                radius_top: 0.068,
                radius_bottom: 0.17,
                height: 0.115,
            },
            [-0.48, 1.275, -0.11],
            Quat::IDENTITY,
        );
        self.rod(Brass, [-0.48, 1.222, -0.11], 0.172, 0.016, Vec3::Y);
    }

    pub(super) fn settle(&mut self) {
        self.legs(0.29);
        self.block(Oak, [0., 0.28, 0.], [1.51, 0.1, 0.72]);
        self.block(Brass, [0., 0.28, 0.], [1.52, 0.016, 0.73]);
        self.block(Walnut, [0., 0.67, -0.32], [1.52, 0.82, 0.12]);
        self.block(Wine, [0., 0.75, -0.225], [1.32, 0.55, 0.15]);
        self.rod(Oak, [0., 1.065, -0.3], 0.052, 1.55, Vec3::X);
        for i in -3..=3 {
            for y in [0.65, 0.875] {
                self.rod(Brass, [i as f32 * 0.17, y, -0.15], 0.017, 0.018, Vec3::Z);
            }
        }
        for s in [-1., 1.] {
            self.block(Wine, [s * 0.321, 0.41, 0.085], [0.63, 0.16, 0.58]);
            self.rod(Wine, [s * 0.321, 0.41, 0.32], 0.079, 0.63, Vec3::X);
            self.block(Oak, [s * 0.702, 0.48, 0.], [0.1, 0.35, 0.63]);
            self.rod(Wine, [s * 0.702, 0.65, 0.03], 0.092, 0.65, Vec3::Z);
            self.ring(Brass, [s * 0.702, 0.65, 0.355], 0.071, 0.009);
        }
    }
}
