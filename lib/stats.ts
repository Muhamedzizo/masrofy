import Constants from "expo-constants";

/** Base URL of the owner's stats Worker, set at build time. Empty = counter and feedback disabled. */
export function getStatsBaseUrl(): string | null {
  const url = Constants.expoConfig?.extra?.statsUrl;
  if (typeof url !== "string" || !url.startsWith("https://")) return null;
  return url.replace(/\/+$/, "");
}
