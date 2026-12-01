/** v1 whole-fixture identity. This study hash includes markers and visualRef. */
const collections = new Set(['floors', 'zones', 'regions', 'rooms', 'volumes', 'surfaces',
  'solids', 'portals', 'slots', 'spawnSeats', 'markers']);
const references = new Set(['floorIds', 'volumeIds', 'objectiveRefs', 'roomIds', 'entranceRefs', 'slotRefs']);
const ascii = (value: unknown): value is string => typeof value === 'string' && /^[\x00-\x7f]*$/.test(value);
const cmp = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
type ObjectValue = Record<string, unknown>;
function normalize(value: unknown, key = '', root = true): unknown {
  if (Array.isArray(value)) {
    const out = value.map(v => normalize(v, '', false));
    if (root && collections.has(key)) {
      const ids = out.map(v => (v as ObjectValue).id);
      if (!ids.every(ascii) || new Set(ids).size !== ids.length) throw Error('collection IDs must be unique ASCII strings');
      out.sort((a, b) => cmp((a as ObjectValue).id as string, (b as ObjectValue).id as string));
    } else if (references.has(key)) {
      if (!out.every(ascii)) throw Error('references must be ASCII strings');
      out.sort((a, b) => cmp(a as string, b as string));
    } else if (['footprintRuns', 'cellsOrStrip', 'edgeCells'].includes(key)) {
      const fields = key === 'edgeCells' ? ['v', 'u'] : ['v', 'uMin', 'uMax'];
      out.sort((a, b) => {
        for (const field of fields) {
          const d = ((a as ObjectValue)[field] as number) - ((b as ObjectValue)[field] as number);
          if (d) return d;
        }
        return 0;
      });
    }
    return out;
  }
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => cmp(a, b)).map(([k, v]) => {
      if (!ascii(k)) throw Error('non-ASCII object key');
      return [k, normalize(v, k, root && key === '')];
    }));
  }
  if (typeof value === 'number' && !Number.isSafeInteger(value)) throw Error('map values must be JS-safe integers');
  return value;
}
export function canonicalMapJson(map: unknown): string { return JSON.stringify(normalize(map)); }
export async function geometryHash(map: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalMapJson(map));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
}
