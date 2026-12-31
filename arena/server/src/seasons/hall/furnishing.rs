use serde_json::{Value, json};
use skyscraper_arena_server::{atrium as a, pcg};

/// Six-metre bays along both long walls, leaving the central aisle, stair
/// landings, bridge and the two ends of the crossing free on all floors.
pub(super) fn place(out: &mut Vec<Value>, room: &pcg::Room, floor: u8, fill: u8, phase: u8) {
    let kit = match room.kind.as_str() {
        "energy" => ["SteamWall", "WritingDesk", "SteamWall", "Settle"],
        "habitat" => ["Settle", "Settle", "Archive", "SteamWall"],
        "reading" => ["WritingDesk", "Archive", "WritingDesk", "Settle"],
        _ => ["Archive", "WritingDesk", "Archive", "Archive"],
    };
    let z = i64::from(floor) * a::STOREY;
    for (row, y) in [2400, a::DEPTH - 2400].into_iter().enumerate() {
        for bay in 0..6 {
            // The north-east vent and the axial exits occupy whole bays.
            if bay == 3 || (row == 0 && bay == 4) {
                continue;
            }
            let x = 3000 + 6000 * bay as i64;
            let n = usize::from(phase) + row * 6 + bay;
            if n % 4 >= usize::from(fill) {
                continue;
            }
            let offset = i64::from(room.floor_half_size) * 500;
            for side in 0..2 {
                let kind = if side == 1 && n % 2 == 0 {
                    "Lamp"
                } else {
                    kit[(n / 2 + side) % kit.len()]
                };
                let x = x + if side == 0 { -offset } else { offset };
                out.push(json!({"kind":kind,"x":x,"y":y,"z":z,"lit":kind=="Lamp"}));
            }
        }
    }
}

/// Ground-floor rally positions, centre first. Dense battles use closer ranks.
pub(super) fn formation(count: usize) -> impl Iterator<Item = (i64, i64)> {
    let stride = ((count as f64).sqrt().ceil() as i64).max(3);
    let step = (16_000 / stride).min(1_600);
    (0..count as i64).map(move |i| {
        let depth = (i / stride + 1) / 2;
        let row = if i / stride % 2 == 0 { depth } else { -depth };
        let rank = (count as i64 - i / stride * stride).min(stride);
        (
            a::WIDTH / 2 + (2 * (i % stride) + 1 - rank) * step / 2,
            a::DEPTH / 2 + row * step,
        )
    })
}
