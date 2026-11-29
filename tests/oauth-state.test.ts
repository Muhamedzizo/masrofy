import { describe, expect, it } from "vitest";
import {
  buildOAuthAuthorizationUrl,
  createOAuthState,
} from "../server/_core/oauth-state";

describe("web OAuth start", () => {
  it("encodes a callback URI and nonce in the state consumed by the server", () => {
    const redirectUri = "https://example.test/api/oauth/callback";
    const state = createOAuthState(redirectUri, "test-nonce");
    const payload = JSON.parse(Buffer.from(state, "base64").toString("utf8"));

    expect(payload).toEqual({ redirectUri, nonce: "test-nonce" });
  });

  it("builds the authorization URL with encoded app, callback, and state parameters", () => {
    const authorizationUrl = buildOAuthAuthorizationUrl({
      portalUrl: "https://login.example.test/",
      appId: "app id",
      redirectUri: "https://api.example.test/api/oauth/callback",
      state: "state-token",
    });
    const url = new URL(authorizationUrl);

    expect(url.origin + url.pathname).toBe("https://login.example.test/app-auth");
    expect(url.searchParams.get("appId")).toBe("app id");
    expect(url.searchParams.get("redirectUri")).toBe("https://api.example.test/api/oauth/callback");
    expect(url.searchParams.get("state")).toBe("state-token");
    expect(url.searchParams.get("responseType")).toBe("code");
  });

  it("rejects non-web callback schemes and missing application IDs", () => {
    expect(() => createOAuthState("javascript:alert(1)", "nonce")).toThrow();
    expect(() =>
      buildOAuthAuthorizationUrl({
        portalUrl: "https://login.example.test",
        appId: "",
        redirectUri: "https://api.example.test/api/oauth/callback",
        state: "state-token",
      }),
    ).toThrow();
  });
});
