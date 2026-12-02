(([stage, prefix, tags, bridges]) => {
  "use strict";
  const randomWord = Deno.core.ops.op_map_random_word;
  const freeze = Object.freeze;
  const serialize = JSON.stringify;
  const isArray = Array.isArray;
  const own = Object.hasOwn;
  const values = ids => freeze((ids ?? []).map(id => freeze({ id })));
  const lookup = (table, key) => own(table, key) ? table[key] : undefined;
  const streams = new Map();
  const ctx = freeze({
    stage,
    volumes: freeze({
      byTag: tag => values(lookup(tags, tag)),
    }),
    ...(stage === "span" ? { candidates: freeze({
      bridgeSpans: (volumeId, { widthCells }) =>
        values(lookup(lookup(bridges, volumeId) ?? {}, widthCells)),
    }) } : {}),
    rng: name => {
      if (typeof name !== "string" || name.length === 0 || name.length > 128) {
        throw new Error("Invalid map RNG stream name");
      }
      if (!streams.has(name)) {
        let counter = 0;
        streams.set(name, freeze({
          int(lo, hi) {
            if (!Number.isSafeInteger(lo) || !Number.isSafeInteger(hi) || hi <= lo || hi - lo > 2 ** 32) {
              throw new Error("Invalid map RNG interval");
            }
            const width = hi - lo;
            const limit = 2 ** 32 - (2 ** 32 % width);
            let word;
            do {
              word = randomWord(serialize([...prefix, name, counter++]));
            } while (word >= limit);
            return lo + word % width;
          },
        }));
      }
      return streams.get(name);
    },
  });
  const NativeDate = Date;
  globalThis.Date = class MapDate extends NativeDate {
    constructor(...args) { super(...(args.length ? args : [0])); }
    static now() { return 0; }
  };
  Math.random = () => { throw new Error("Use ctx.rng for deterministic map choices"); };
  delete globalThis.Deno;
  delete globalThis.__bootstrap;
  delete globalThis.__infra;
  delete globalThis.console;
  Object.defineProperty(globalThis, "__arenaMapGenerate", { value() {
    const operations = __arenaRule.generate(ctx);
    if (!isArray(operations) || operations.length > 256) {
      throw new Error("Map rule must return at most 256 operations");
    }
    const result = serialize(operations);
    if (result.length > 65536) throw new Error("Map operations exceed 64 KiB");
    return result;
  }});
})
