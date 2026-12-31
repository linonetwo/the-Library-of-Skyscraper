#import bevy_pbr::forward_io::VertexOutput

// Local mesh, not a camera filter. x: phase, y: absolute stage age, z: floor half.
@group(#{MATERIAL_BIND_GROUP}) @binding(0) var<uniform> stage: vec4<f32>;

fn grain(p: vec2<f32>) -> f32 {
    return fract(sin(dot(floor(p), vec2(123.4, 345.6))) * 4375.2);
}

fn line(x: f32, w: f32) -> f32 {
    return 1.0 - smoothstep(w, w + 0.015, abs(x));
}

@fragment
fn fragment(in: VertexOutput) -> @location(0) vec4<f32> {
    let p = in.uv * 2.0 - 1.0;
    let t = stage.y;
    let ink = vec3(0.042, 0.009, 0.027);
    let cinnabar = vec3(1.15, 0.075, 0.012);
    let gold = vec3(2.4, 1.13, 0.20);

    // Ground plane already has a perspective-correct world position.
    if stage.x == 3.0 {
        if any(abs(in.world_position.xz) > vec2(stage.z)) { discard; }
        let fiber = grain(p * vec2(87.0, 160.0));
        let q = abs(p) * (1.0 + 0.20 * exp(-18.0 * t)) + vec2(0.026 * (fiber - 0.5));
        let d = max(q.x, q.y);
        let rim = line(d - 0.77, 0.044) + line(d - 0.66, 0.012);
        let hooks = line(q.x - 0.46, 0.042) * step(0.13, q.y) * step(q.y, 0.48)
            + line(q.y - 0.46, 0.048) * step(q.x, 0.46)
            + line(q.y - 0.22, 0.046) * step(q.x, 0.30)
            + line(q.x - 0.23, 0.043) * step(q.y, 0.22);
        let glyph = min(1.0, rim + hooks + line(d - 0.052, 0.042));
        let soak = 1.0 - smoothstep(0.81, 0.86 + 0.13 * fiber * t, d);
        let color = mix(ink, mix(gold, cinnabar, smoothstep(0.04, 0.65, t)), glyph);
        return vec4(color, soak * (0.85 + 0.15 * glyph) * (1.0 - smoothstep(0.55, 1.0, t)));
    }
    if stage.x == 2.0 {
        let x = in.uv.x;
        let arc = sin(x * 3.14159);
        let y = p.y + 0.32 * arc;
        let dry = grain(vec2(x * 12.0, y * 62.0));
        let width = (0.27 + 0.42 * x) * arc * (0.75 + 0.5 * dry);
        let core = line(y, 0.54 * width);
        let edge = line(y - width, 0.035) + line(y + width * 1.3, 0.015);
        let alpha = min(1.0, line(y, width) + edge) * (1.0 - smoothstep(0.07, 0.42, t));
        return vec4(mix(mix(cinnabar, ink, core), gold, min(1.0, edge)), alpha);
    }

    // The three gathering arcs split apart on a real interruption.
    let broken = stage.x == 1.0;
    let radius = select(0.78 - 0.60 * t, 0.18 + 0.63 * t, broken);
    var strokes = 0.0;
    for (var i = 0; i < 3; i++) {
        let n = f32(i);
        let angle = n * 2.0944 + t * select(3.9, -1.2, broken);
        let dir = vec2(cos(angle), sin(angle));
        let u = dot(p, dir.yx * vec2(-1.0, 1.0)) / select(0.58, 0.39, broken);
        let f = dot(p, dir) - radius + u * u * select(0.38, 0.078, broken);
        let fiber = grain(vec2(f * 110.0, u * 7.0));
        strokes += line(f, (0.1 - 0.02 * n) * (1.0 - abs(u)) * (0.5 + fiber)) * step(abs(u), 0.97);
    }
    let r = length(p);
    let spark = select(exp(-8.0 * r) + line(p.x * p.y, 0.002) * max(0.0, 0.65 - r), 0.0, broken);
    let alpha = min(1.0, strokes + spark + 0.31 * exp(-8.0 * abs(r - radius)));
    return vec4(mix(cinnabar, gold, min(1.0, spark + strokes * 0.7)), alpha * select(1.0, 1.0 - t*t, broken));
}
