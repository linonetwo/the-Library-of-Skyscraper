//! Uniformly spaced reference poses. Do not duplicate the closing frame.

/// Metres except for `step` (fraction of stride) and `swing` (degrees).
/// Upper-body channels use the shared clock; opposite limbs sample half a cycle later.
#[derive(Clone, Copy, Debug, Default)]
pub struct Key {
    pub sway: f32,
    pub rise: f32,
    pub breath: f32,
    pub step: f32,
    /// Sole height above the ground. Zero denotes contact.
    pub lift: f32,
    pub swing: f32,
}

#[derive(Clone, Copy, Debug)]
pub struct Clip<'a> {
    /// Root travel per full cycle, not per footfall. Zero for a stationary clip.
    pub stride: f32,
    keys: &'a [Key],
}

impl<'a> Clip<'a> {
    /// Supply one or more keys, e.g. resampled from a reference video.
    pub const fn new(stride: f32, keys: &'a [Key]) -> Self {
        assert!(!keys.is_empty());
        Self { stride, keys }
    }

    pub(super) fn key(self, phase: f32) -> Key {
        let n = self.keys.len();
        let frame = phase * n as f32;
        // Allow roundoff from the half-cycle offset and frame conversion.
        // Snap time, not height: even a small authored lift matters.
        let nearest = frame.round();
        if (frame - nearest).abs() <= 2. * f32::EPSILON * n as f32 {
            return self.keys[nearest as usize % n];
        }
        let i = frame as usize % n;
        let (a, b) = (self.keys[i], self.keys[(i + 1) % n]);
        let lerp = |x: f32, y: f32| x + (y - x) * frame.fract();
        Key {
            sway: lerp(a.sway, b.sway),
            rise: lerp(a.rise, b.rise),
            breath: lerp(a.breath, b.breath),
            step: lerp(a.step, b.step),
            lift: lerp(a.lift, b.lift),
            swing: lerp(a.swing, b.swing),
        }
    }
}

const fn rest(sway: f32, breath: f32, swing: f32) -> Key {
    Key {
        sway,
        rise: -0.018,
        breath,
        step: 0.,
        lift: 0.,
        swing,
    }
}

/// Weight on one leg, relaxed arms, feet fixed during inhalation and exhalation.
pub const IDLE: Clip<'static> = Clip::new(
    0.,
    &[
        rest(0.030, 0.000, -7.),
        rest(0.034, 0.009, -6.),
        rest(0.035, 0.014, -5.),
        rest(0.031, 0.005, -6.),
    ],
);

const fn gait(sway: f32, rise: f32, step: f32, lift: f32, swing: f32) -> Key {
    Key {
        sway,
        rise,
        breath: 0.,
        step,
        lift,
        swing,
    }
}

/// During stance (first half), step = 0.25 − phase cancels root travel exactly.
pub const WALK: Clip<'static> = Clip::new(
    1.08,
    &[
        gait(0.000, 0.000, 0.250, 0.000, -22.),
        gait(0.022, -0.020, 0.125, 0.000, -17.),
        gait(0.035, 0.008, 0.000, 0.000, -5.),
        gait(0.022, 0.020, -0.125, 0.000, 10.),
        gait(0.000, 0.000, -0.250, 0.000, 16.),
        gait(-0.022, -0.020, -0.190, 0.068, 10.),
        gait(-0.035, 0.008, -0.030, 0.108, -5.),
        gait(-0.022, 0.020, 0.165, 0.050, -17.),
    ],
);
