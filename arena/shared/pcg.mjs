/** Editor client; generation and validation live in arena/server/src/pcg.rs. */
export function defaultPcgRecipe() {
  return {
    version: 1,
    fixed: [{ x: 0, y: 0, kind: 'library', floorHalfSize: 3 }],
    startRadius: 1,
    kinds: ['library', 'energy', 'farm', 'habitat'],
  };
}

/** World metres -> screen pixels before camera pan and zoom. */
export function projectIso({ x, y, z = 0 }) {
  return { x: 64 * (x - y), y: 32 * (x + y) - 78.384 * z };
}

/** bounds is a half-open room rectangle; seed is uint32 or 16 hex digits. */
export async function generatePcg(recipe, { seed, bounds, floor = 0, signal }) {
  const response = await fetch('/api/pcg/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ recipe, seed, bounds, floor }),
    signal,
  });
  if (!response.ok) {
    const text = await response.text();
    let message;
    try { message = JSON.parse(text).error; } catch { /* Axum JSON rejection */ }
    throw new Error(message || text || `PCG HTTP ${response.status}`);
  }
  return response.json();
}
