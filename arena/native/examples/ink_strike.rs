//! Read a real sim8 training timeline. See ink_strike/README.md.
use bevy::prelude::*;
use std::path::PathBuf;
#[path = "ink_strike/ink.rs"]
mod ink;
#[path = "ink_strike/stage.rs"]
mod stage;
#[path = "ink_strike/track.rs"]
mod track;

#[derive(Resource)]
struct Playback {
    track: track::Track,
    tick: f32,
    running: bool,
    directory: PathBuf,
    capture: Option<PathBuf>,
}

fn main() {
    let path =
        PathBuf::from(std::env::var_os("INK_REPLAY").expect("Set INK_REPLAY to a timeline JSON"));
    let file = std::fs::File::open(&path).expect("Could not open timeline");
    let timeline: track::Timeline = serde_json::from_reader(file).expect("Invalid sim8 timeline");
    let track = timeline.first_cast().expect("No accepted ink-strike cast");
    let tick = std::env::var("INK_TICK")
        .ok()
        .map(|s| s.parse().expect("Invalid tick"))
        .unwrap_or(track.start as f32);
    let capture = std::env::var_os("INK_CAPTURE").map(PathBuf::from);
    App::new()
        .add_plugins(DefaultPlugins.set(WindowPlugin {
            primary_window: Some(Window {
                resolution: (1280, 800).into(),
                ..default()
            }),
            ..default()
        }))
        .add_plugins(MaterialPlugin::<ink::Ink>::default())
        .insert_resource(Playback {
            directory: path.parent().unwrap().into(),
            running: capture.is_none(),
            track,
            tick,
            capture,
        })
        .insert_resource(ClearColor(Color::srgb_u8(14, 24, 35)))
        .insert_resource(AmbientLight::NONE)
        .add_systems(Startup, (stage::setup, ink::spawn))
        .add_systems(Update, (control, ink::paint, screenshot).chain())
        .run();
}

fn control(mut p: ResMut<Playback>, keys: Res<ButtonInput<KeyCode>>, time: Res<Time>) {
    if p.capture.is_some() {
        return;
    }
    let start = p.track.start as f32;
    let end = p.track.end as f32;
    if keys.just_pressed(KeyCode::Space) {
        if p.tick >= end {
            p.tick = start;
        }
        p.running = !p.running;
    }
    if keys.just_pressed(KeyCode::KeyR) {
        p.tick = start;
        p.running = true;
    }
    for (key, delta) in [(KeyCode::ArrowLeft, -1.), (KeyCode::ArrowRight, 1.)] {
        if keys.just_pressed(key) {
            p.running = false;
            p.tick = (p.tick.floor() + delta).clamp(start, end);
        }
    }
    if p.running {
        p.tick = (p.tick + time.delta_secs() * 1000. / p.track.tick_ms as f32).min(end);
        if p.tick >= end {
            p.running = false;
        }
    }
}

fn screenshot(mut commands: Commands, play: Res<Playback>, mut count: Local<u32>) {
    use bevy::render::view::screenshot::{Screenshot, ScreenshotCaptured, save_to_disk};
    let Some(path) = play.capture.clone() else {
        return;
    };
    *count += 1;
    if *count == 18 {
        commands
            .spawn(Screenshot::primary_window())
            .observe(save_to_disk(path))
            .observe(
                |_: On<ScreenshotCaptured>, mut exit: MessageWriter<AppExit>| {
                    exit.write(AppExit::Success);
                },
            );
    }
}
