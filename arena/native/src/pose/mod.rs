//! Shared 2D rig for layered drawing and frame baking. Sample once per actor.
//! Points are projected metres, right/up, relative to the ground pivot `[0, 0]`.
//! For a top-left canvas use `pivot_px + [x, -y] * pixels_per_metre`.
//! The rig never moves the actor: use `distance / WALK.stride` or `time / breath_period`
//! as phase. Bake a cycle at `i / frame_count`, excluding the duplicate endpoint.
//!
//! ```
//! use arena_native::pose::{Body, Direction, WALK};
//! let pose = WALK.sample(0.25, Direction::SW, Body::default());
//! let sleeve = pose.right.forearm; // fit the sleeve between `from` and `to`
//! let prop = pose.right.grip().attach([0.02, 0.04], 0.);
//! let tip = prop.map([0.42, 0.04]); // use the same transform for effects
//! ```

mod motion;
pub mod wardrobe;
pub use self::motion::{Clip, IDLE, Key, WALK};

pub type Point = [f32; 2];

/// Camera-relative, clockwise from screen right. S faces the viewer.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Direction {
    E,
    SE,
    S,
    SW,
    W,
    NW,
    N,
    NE,
}

impl Direction {
    /// Orthographic 30° view; left is the actor's anatomical left.
    pub fn projector(self) -> impl Fn(f32, f32, f32) -> Point {
        let (s, c) = (self as u8 as f32 * std::f32::consts::FRAC_PI_4).sin_cos();
        move |left, forward, up| {
            [
                left * s + forward * c,
                (left * c - forward * s) * 0.5 + up * 0.866_025_4,
            ]
        }
    }
}

/// Local dimensions in metres, independent of clothing and atlas resolution.
#[derive(Clone, Copy, Debug)]
pub struct Body {
    pub hip_height: f32,
    pub torso: f32,
    pub shoulder_width: f32,
    pub arm_length: f32,
}

impl Default for Body {
    fn default() -> Self {
        Self {
            hip_height: 0.88,
            torso: 0.50,
            shoulder_width: 0.36,
            arm_length: 0.60,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Bone {
    pub from: Point,
    pub to: Point,
}

impl Bone {
    /// Bind at a fraction of the bone, e.g. spine 0 = belt, neck 1 = head centre.
    pub fn socket(self, t: f32) -> Socket {
        let dx = self.to[0] - self.from[0];
        let dy = self.to[1] - self.from[1];
        Socket {
            position: [self.from[0] + dx * t, self.from[1] + dy * t],
            radians: dy.atan2(dx),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Socket {
    pub position: Point,
    pub radians: f32,
}

impl Socket {
    /// Place a replacement part with its own pivot and angular offset (radians).
    /// The returned transform maps the artwork's pivot back onto this socket.
    pub fn attach(self, pivot: Point, angle: f32) -> Self {
        let oriented = Self {
            radians: self.radians + angle,
            ..self
        };
        Self {
            position: oriented.map([-pivot[0], -pivot[1]]),
            ..oriented
        }
    }

    /// Map a rigid accessory's local point in metres. Before attachment +X follows the bone.
    pub fn map(self, [x, y]: Point) -> Point {
        let (s, c) = self.radians.sin_cos();
        [
            self.position[0] + c * x - s * y,
            self.position[1] + s * x + c * y,
        ]
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Side {
    pub thigh: Bone,
    /// `shin.to` is the sole, not the centre of the shoe.
    pub shin: Bone,
    pub planted: bool,
    pub upper_arm: Bone,
    pub forearm: Bone,
}

impl Side {
    pub fn grip(self) -> Socket {
        self.forearm.socket(1.)
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Pose {
    pub phase: f32,
    pub direction: Direction,
    pub spine: Bone,
    pub neck: Bone,
    pub left: Side,
    pub right: Side,
}

impl Clip<'_> {
    pub fn sample(self, phase: f32, direction: Direction, body: Body) -> Pose {
        let phase = phase.rem_euclid(1.);
        let key = self.key(phase);
        let p = direction.projector();
        let bone = |from, to| Bone { from, to };
        let hips = body.hip_height + key.rise;
        let chest = hips + body.torso + key.breath;
        let lean = key.sway * 0.65;
        let spine = bone(p(key.sway, 0., hips), p(lean, 0.035, chest));
        let neck = bone(spine.to, p(lean, 0.055, chest + 0.19));
        let side = |sign: f32, k: Key| {
            let step = k.step * self.stride;
            let hip = p(key.sway + sign * 0.09, 0., hips);
            let knee = p(
                key.sway * 0.5 + sign * 0.09,
                step * 0.5 + 0.06 + k.lift,
                (hips + k.lift) * 0.5,
            );
            let foot = p(sign * 0.09, step, k.lift);

            let lateral = lean + sign * body.shoulder_width * 0.5;
            let shoulder = p(lateral, 0.035, chest);
            let half = body.arm_length * 0.5;
            let (s, c) = k.swing.to_radians().sin_cos();
            let reach = 0.035 + half * s;
            let height = chest - half * c;
            let elbow = p(lateral + sign * 0.035, reach, height);
            let (s, c) = (k.swing + 16.).to_radians().sin_cos();
            let hand = p(lateral + sign * 0.015, reach + half * s, height - half * c);
            Side {
                thigh: bone(hip, knee),
                shin: bone(knee, foot),
                planted: k.lift == 0.,
                upper_arm: bone(shoulder, elbow),
                forearm: bone(elbow, hand),
            }
        };
        Pose {
            phase,
            direction,
            spine,
            neck,
            left: side(1., key),
            right: side(-1., self.key(phase + 0.5)),
        }
    }
}

#[cfg(test)]
mod tests;
