// Report links can override the browser locale for both reports and seats.
export const seasonLanguage =
  new URLSearchParams(globalThis.location?.search).get("lang") ||
  globalThis.navigator?.language ||
  globalThis.document?.documentElement.lang ||
  "zh";

export const isEnglish = (language: string) => /^en(-|$)/i.test(language);
export const english = isEnglish(seasonLanguage);
