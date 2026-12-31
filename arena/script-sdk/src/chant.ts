import type { BlinkLanding, BoltTarget, SlowNetAnchor } from './views.ts';

declare const observationHandle: unique symbol;
declare const channelHandle: unique symbol;
export interface ChantInput { readonly actorId: string; readonly targetId: string; readonly tick: number }
/** Values are from this invocation's authorized snapshot; the host owns the product identity. */
export interface ChantObservation {
  readonly enemyId: string; readonly roomId: string | null; readonly hp: number;
  readonly [observationHandle]: true;
}
export interface ChantChannel { readonly [channelHandle]: true }
export interface ChantApi {
  observe(): ChantObservation;
  channel(observation: ChantObservation): ChantChannel;
  seal(channel: ChantChannel): void;
}
export type ChantInkStrike = (input: ChantInput, api: ChantApi) => void;

declare const pipelineHandle: unique symbol;
interface PointChantApi<Observation, Route> {
  observe(): Observation;
  pipeline(observation: Observation): Route;
  decorator(route: Route): void;
}

export type BlinkObservation = BlinkLanding & { readonly [observationHandle]: 'blink' };
export interface BlinkRoute { readonly [pipelineHandle]: true }
export interface BlinkChantApi extends PointChantApi<BlinkObservation, BlinkRoute> {}
export type ChantBlink = (input: ChantInput, api: BlinkChantApi) => void;

export type SlowNetObservation = SlowNetAnchor & { readonly [observationHandle]: 'slow-net' };
export interface SlowNetRoute { readonly [pipelineHandle]: 'slow-net' }
export type SlowNetChantApi = PointChantApi<SlowNetObservation, SlowNetRoute>;
export type ChantSlowNet = (input: ChantInput, api: SlowNetChantApi) => void;

export type FolioBoltObservation = BoltTarget & { readonly [observationHandle]: 'folio-bolt' };
export interface FolioBoltRoute { readonly [pipelineHandle]: 'folio-bolt' }
export type FolioBoltChantApi = PointChantApi<FolioBoltObservation, FolioBoltRoute>;
export type ChantFolioBolt = (input: ChantInput, api: FolioBoltChantApi) => void;
