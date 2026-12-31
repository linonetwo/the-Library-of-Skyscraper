export function chantSlowNet(input, api) {
  api.decorator(api.pipeline(api.observe()));
}
