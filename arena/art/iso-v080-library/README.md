# Library furnishing study

Two source sheets were generated with GPT Image 2 via the workspace's
proxy-imagegen skill: six orthographic material swatches and eight furniture
objects on chroma key. Source PNGs live in source/; the generated manifest
records their hashes. Rebuild after `npm ci` in arena/art with
`node arena/art/iso-v080-library/build.mjs` at the repository root.

The art build key-removes the background and registers each object around a
picked ground point. Every floor frame is a 128×64 diamond geometrically
projected from albedo. The 26 frames fit on one lossless WebP atlas. These
textures omit floor shadows and ground glow. Furniture caster/shadow behavior
and fixtures are separate runtime work.

Open the development client with `?library=furnished`; the placements dress
the existing library-v5.0 study. New floors, rooms and solid interactive
furniture use the tower's authoritative geometry in the wider v0.8 work.
