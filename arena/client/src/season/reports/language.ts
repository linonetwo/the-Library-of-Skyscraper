// The season client defaults to Chinese. Allow a report link to override it.
export const english =
  typeof document !== "undefined" &&
  (
    new URLSearchParams(location.search).get("lang") ??
    document.documentElement.lang
  )
    .toLowerCase()
    .split("-")[0] === "en";
