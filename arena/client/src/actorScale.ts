/** Fixed family calibration from standing silhouettes, never per-frame normalization.
 * Player idle foot-to-crown 130.8–135.8px; guard 104.8–106.8px at atlas scale.
 * Uniform scale preserves authored proportions and grounded collapse/attack poses.
 * Crown includes hair; this is not an anatomical four-head certification. */
export const actorFamilyScale = { player: 1, libraryGuard: 1.25 } as const;

/** Enemy overlays use the same foot origin and family ruler as the body. */
export const guardPresentation = {
  scale: actorFamilyScale.libraryGuard,
  titleY: -113 * actorFamilyScale.libraryGuard,
  healthY: -101 * actorFamilyScale.libraryGuard,
  hitBounds: { x: -24 * actorFamilyScale.libraryGuard,
    y: -109 * actorFamilyScale.libraryGuard,
    width: 48 * actorFamilyScale.libraryGuard,
    height: 115 * actorFamilyScale.libraryGuard },
} as const;
