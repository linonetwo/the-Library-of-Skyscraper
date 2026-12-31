export function chantBlink(input, api) {
  api.decorator(api.pipeline(api.observe()));
}
