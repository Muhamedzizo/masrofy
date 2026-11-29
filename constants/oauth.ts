import * as Linking from "expo-linking";
import Constants from "expo-constants";
import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import * as ReactNative from "react-native";

const configuredScheme = Constants.expoConfig?.scheme;
const appScheme = Array.isArray(configuredScheme)
  ? configuredScheme[0] ?? ""
  : configuredScheme ?? "";

const extra = (Constants.expoConfig?.extra ?? {}) as Record<string, string | undefined>;

const env = {
  portal: extra.oauthPortalUrl ?? process.env.EXPO_PUBLIC_OAUTH_PORTAL_URL ?? "",
  server: extra.oauthServerUrl ?? process.env.EXPO_PUBLIC_OAUTH_SERVER_URL ?? "",
  appId: extra.appId ?? process.env.EXPO_PUBLIC_APP_ID ?? "",
  ownerId: process.env.EXPO_PUBLIC_OWNER_OPEN_ID ?? "",
  ownerName: process.env.EXPO_PUBLIC_OWNER_NAME ?? "",
  apiBaseUrl: extra.apiBaseUrl ?? process.env.EXPO_PUBLIC_API_BASE_URL ?? "",
  deepLinkScheme: appScheme,
};

export const OAUTH_PORTAL_URL = env.portal;
export const OAUTH_SERVER_URL = env.server;
export const APP_ID = env.appId;
export const OWNER_OPEN_ID = env.ownerId;
export const OWNER_NAME = env.ownerName;
export const API_BASE_URL = env.apiBaseUrl;

/** Return the configured API URL, or derive the Expo Web API host from Metro. */
export function getApiBaseUrl(): string {
  if (API_BASE_URL) return API_BASE_URL.replace(/\/$/, "");

  if (ReactNative.Platform.OS === "web" && typeof window !== "undefined" && window.location) {
    const { protocol, hostname } = window.location;
    const apiHostname = hostname.replace(/^8081-/, "3000-");
    if (apiHostname !== hostname) return `${protocol}//${apiHostname}`;
  }

  return "";
}

export const SESSION_TOKEN_KEY = "app_session_token";
export const USER_INFO_KEY = "manus-runtime-user-info";
export const PENDING_OAUTH_STATE_KEY = "masrofy-pending-oauth-state";

/** OAuth state is ASCII JSON (URI + UUID), so browser btoa can encode it directly. */
const encodeState = (value: string) => {
  if (typeof globalThis.btoa === "function") return globalThis.btoa(value);
  const BufferImpl = (globalThis as Record<string, any>).Buffer;
  if (BufferImpl) return BufferImpl.from(value, "utf-8").toString("base64");
  throw new Error("Base64 encoding is unavailable on this device");
};

/**
 * Get the redirect URI for OAuth callback.
 * - Web: the backend start endpoint constructs the absolute API callback URL.
 * - Native: use the app's configured scheme so it matches Android/iOS intent filters.
 */
export const getRedirectUri = () => {
  if (ReactNative.Platform.OS === "web") {
    const apiBase = getApiBaseUrl();
    if (apiBase) return `${apiBase.replace(/\/$/, "")}/api/oauth/callback`;
    if (typeof window !== "undefined" && window.location?.origin) {
      return `${window.location.origin}/api/oauth/callback`;
    }
    throw new Error("The OAuth callback URL is unavailable");
  }

  if (!env.deepLinkScheme) {
    throw new Error("The app deep-link scheme is not configured");
  }
  return Linking.createURL("/oauth/callback", {
    scheme: env.deepLinkScheme,
  });
};

function makeAuthorizationUrl(redirectUri: string, state: string) {
  if (!OAUTH_PORTAL_URL || !APP_ID) {
    throw new Error("Manus login configuration is unavailable");
  }
  const portalBase = OAUTH_PORTAL_URL.replace(/\/+$/, "");
  const url = new URL(`${portalBase}/app-auth`);
  url.searchParams.set("appId", APP_ID);
  url.searchParams.set("redirectUri", redirectUri);
  url.searchParams.set("state", state);
  url.searchParams.set("responseType", "code");
  return url.toString();
}

async function getNativeLoginUrl() {
  const redirectUri = getRedirectUri();
  const state = encodeState(
    JSON.stringify({
      redirectUri,
      nonce: Crypto.randomUUID(),
    }),
  );
  await SecureStore.setItemAsync(PENDING_OAUTH_STATE_KEY, state);
  return makeAuthorizationUrl(redirectUri, state);
}

async function getWebLoginUrl() {
  const apiBase = getApiBaseUrl().replace(/\/$/, "");
  const endpoint = apiBase ? `${apiBase}/api/oauth/start` : "/api/oauth/start";
  const response = await fetch(endpoint, {
    method: "POST",
    credentials: "include",
  });
  const result = (await response.json().catch(() => ({}))) as {
    authorizationUrl?: string;
    error?: string;
  };
  if (!response.ok || typeof result.authorizationUrl !== "string") {
    throw new Error(result.error || "Could not start Manus sign-in");
  }
  return result.authorizationUrl;
}

/** Start the Manus OAuth flow; native callbacks return through the app deep link. */
export async function startOAuthLogin(): Promise<string | null> {
  if (ReactNative.Platform.OS === "web") {
    const loginUrl = await getWebLoginUrl();
    if (typeof window !== "undefined") window.location.href = loginUrl;
    return null;
  }

  const loginUrl = await getNativeLoginUrl();
  try {
    await Linking.openURL(loginUrl);
  } catch {
    await SecureStore.deleteItemAsync(PENDING_OAUTH_STATE_KEY);
    throw new Error("تعذر فتح صفحة تسجيل الدخول. حاول مرة أخرى.");
  }
  return null;
}
