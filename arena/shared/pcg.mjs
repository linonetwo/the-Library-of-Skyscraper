import defaults from './pcg-default.json' with { type: 'json' };

/** Return an editable copy without mutating the editor's shared JSON import. */
export function defaultPcgRecipe() {
  return structuredClone(defaults);
}

/** World metres -> screen pixels before camera pan and zoom. */
export function projectIso({ x, y, z = 0 }) {
  return { x: 64 * (x - y), y: 32 * (x + y) - 78.384 * z };
}

/** bounds is a half-open room rectangle; seed is uint32 or 16 hex digits. */
export async function generatePcg(recipe, { seed, bounds, floor = 0, from, to, signal }) {
  const query = from != null && to != null ? `?${new URLSearchParams({ from, to })}` : '';
  const response = await fetch(`/api/pcg/generate${query}`, {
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
