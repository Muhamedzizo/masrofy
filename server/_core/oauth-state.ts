import { randomBytes } from "node:crypto";

type AuthorizationUrlInput = {
  portalUrl: string;
  appId: string;
  redirectUri: string;
  state: string;
};

export function createOAuthState(
  redirectUri: string,
  nonce = randomBytes(32).toString("base64url"),
): string {
  const callback = new URL(redirectUri);
  if (
    (callback.protocol !== "https:" && callback.protocol !== "http:") ||
    callback.username ||
    callback.password ||
    !nonce.trim()
  ) {
    throw new Error("OAuth redirect URI or nonce is invalid");
  }
  return Buffer.from(
    JSON.stringify({ redirectUri: callback.toString(), nonce }),
    "utf8",
  ).toString("base64");
}

export function buildOAuthAuthorizationUrl({
  portalUrl,
  appId,
  redirectUri,
  state,
}: AuthorizationUrlInput): string {
  if (!appId.trim() || !state.trim()) {
    throw new Error("OAuth application configuration is incomplete");
  }
  const portalBase = portalUrl.replace(/\/+$/, "");
  const url = new URL(`${portalBase}/app-auth`);
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("OAuth portal URL is invalid");
  }
  url.searchParams.set("appId", appId);
  url.searchParams.set("redirectUri", redirectUri);
  url.searchParams.set("state", state);
  url.searchParams.set("responseType", "code");
  return url.toString();
}
