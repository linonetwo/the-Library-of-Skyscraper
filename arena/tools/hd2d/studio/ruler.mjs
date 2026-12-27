// Coordinates measured in the source cel. A ponytail or hat is not the crown.
export const cels = [
  {id:"small", label:"居民", cm:122, crown:0, chin:281, sole:1124, pivot:220},
  {id:"hero", label:"主角", cm:162, crown:0, chin:238, sole:983, pivot:214},
  {id:"peer", label:"同行者", cm:162, crown:34, chin:262, sole:1002, pivot:248},
  {id:"tall", label:"高个", cm:188, crown:0, chin:301, sole:1204, pivot:209},
];

export function ruler({cm, crown, chin, sole, pivot}, pitch) {
  const height = cm / 100;
  const head = height / 4;
  const unit = head / (chin - crown);
  const projection = Math.cos(pitch);
  return {
    // Re-register the chin instead of shrinking a whole sprite to fit its hair.
    y: row => row <= chin
      ? height + (crown - row) * unit
      : 3 * head * (sole - row) / (sole - chin),
    // The vertical plane foreshortens, its width otherwise would not.
    x: col => (col - pivot) * projection * height / (sole - crown),
    projectedHeight: height * projection,
  };
}
