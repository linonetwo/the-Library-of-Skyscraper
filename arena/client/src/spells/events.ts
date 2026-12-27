import type { TacticalEvent } from '../../../shared/tactical';

export type Point = { x: number; y: number };
export type Cue =
  | { kind: 'charge' | 'break'; tip: Point }
  | { kind: 'strike'; tip?: Point; impact: Point; damage?: number }
  | { kind: 'fold' | 'recoil'; origin: Point }
  | { kind: 'blink'; origin: Point; landing: Point };

/** Sim8 only. Supply the accepted start or latest terminal event of ONE cast,
 * never a live pose as a substitute for a missing historical tip. */
export function inkCue(event: TacticalEvent, project: (x: number, y: number) => Point,
  tip?: Point): Cue | undefined {
  if (event.action !== 'cast') return;
  if (event.phase === 'started' && tip) return { kind: 'charge', tip };
  if (event.phase === 'interrupted' && tip) return { kind: 'break', tip };
  const p = event.targetPosition;
  if (event.phase !== 'released' || !p) return;
  const { hpBefore, hpAfter } = event.values;
  const damage = hpBefore != null && hpAfter != null ? hpBefore - hpAfter : undefined;
  if (damage != null && damage <= 0) return;
  return { kind: 'strike', tip, impact: project(p.x, p.y), damage };
}
