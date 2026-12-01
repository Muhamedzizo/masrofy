// Load environment variables with proper priority (system > .env)
import "./scripts/load-env.js";
import type { ExpoConfig } from "expo/config";

// Bundle ID format: space.manus.<project_name_dots>.<timestamp>
// e.g., "my-app" created at 2024-01-15 10:30:45 -> "space.manus.my.app.t20240115103045"
// Bundle ID can only contain letters, numbers, and dots
// Android requires each dot-separated segment to start with a letter
const rawBundleId = "space.manus.masrofy3.t132338731190769";
const bundleId =
  rawBundleId
    .replace(/[-_]/g, ".") // Replace hyphens/underscores with dots
    .replace(/[^a-zA-Z0-9.]/g, "") // Remove invalid chars
    .replace(/\.+/g, ".") // Collapse consecutive dots
    .replace(/^\.+|\.+$/g, "") // Trim leading/trailing dots
    .toLowerCase()
    .split(".")
    .map((segment) => {
      // Android requires each segment to start with a letter
      // Prefix with 'x' if segment starts with a digit
      return /^[a-zA-Z]/.test(segment) ? segment : "x" + segment;
    })
    .join(".") || "space.manus.app";
// Extract timestamp from bundle ID and prefix with "manus" for deep link scheme
// e.g., "space.manus.my.app.t20240115103045" -> "manus20240115103045"
const timestamp = bundleId.split(".").pop()?.replace(/^t/, "") ?? "";
const schemeFromBundleId = `manus${timestamp}`;

const env = {
  // App branding - update these values directly (do not use env vars)
  appName: "مصروفي",
  appSlug: "msrofy",
  scheme: schemeFromBundleId,
  iosBundleId: bundleId,
  androidPackage: bundleId,
};

// Expo serializes this browser-safe subset into native and web bundles. The server-only
// MANUS_API_KEY and MANUS_JWT_SECRET must never enter this object.
const publicRuntime = {
  oauthPortalUrl:
    process.env.MANUS_OAUTH_PORTAL_URL ??
    process.env.VITE_OAUTH_PORTAL_URL ??
    process.env.EXPO_PUBLIC_OAUTH_PORTAL_URL ??
    "",
  oauthServerUrl:
    process.env.MANUS_OAUTH_API_URL ??
    process.env.OAUTH_SERVER_URL ??
    process.env.EXPO_PUBLIC_OAUTH_SERVER_URL ??
    "",
  appId:
    process.env.MANUS_PROJECT_ID ??
    process.env.VITE_APP_ID ??
    process.env.EXPO_PUBLIC_APP_ID ??
    "",
  apiBaseUrl:
    process.env.EXPO_PUBLIC_API_BASE_URL ??
    "https://masrofy3-ndhijwex.manus.space",
  // Owner stats Worker (anonymous counter + feedback). Set EXPO_PUBLIC_STATS_URL to override, empty = disabled.
  statsUrl: process.env.EXPO_PUBLIC_STATS_URL ?? "https://masrofy-stats.zizoelnegm12.workers.dev",
  // AdMob banner unit (public value, not a secret).
  admobBannerId: process.env.EXPO_PUBLIC_ADMOB_BANNER_ID ?? "ca-app-pub-3558723775560947/6552896982",
  updateManifestUrl:
    process.env.EXPO_PUBLIC_UPDATE_MANIFEST_URL ??
    "https://muhamedzizo.github.io/masrofy/latest.json",
};

const config: ExpoConfig & { logoUrl: string } = {
  logoUrl: "https://files.manuscdn.com/user_upload_by_module/session_file/310519663786239181/cQpjiGCvumNhgCsn.png",
  owner: "elzoz12s-team",
  name: env.appName,
  slug: env.appSlug,
  version: "1.0.9",
  extra: {
    ...publicRuntime,
    eas: {
      projectId: "2468de3f-8887-4bc1-9f28-2791032d77aa",
    },
  },
  orientation: "portrait",
  icon: "./assets/images/icon.png",
  scheme: env.scheme,
  userInterfaceStyle: "light",
  ios: {
    supportsTablet: true,
    bundleIdentifier: env.iosBundleId,
    "infoPlist": {
        "ITSAppUsesNonExemptEncryption": false
      }
  },
  android: {
    versionCode: 11,
    adaptiveIcon: {
      backgroundColor: "#F7F5EF",
      foregroundImage: "./assets/images/android-icon-foreground.png",
      backgroundImage: "./assets/images/android-icon-background.png",
      monochromeImage: "./assets/images/android-icon-monochrome.png",
    },
    predictiveBackGestureEnabled: false,
    allowBackup: false,
    blockedPermissions: [
      "android.permission.READ_EXTERNAL_STORAGE",
      "android.permission.SYSTEM_ALERT_WINDOW",
      "android.permission.WRITE_EXTERNAL_STORAGE",
    ],
    package: env.androidPackage,
    intentFilters: [
      {
        action: "VIEW",
        autoVerify: true,
        data: [
          {
            scheme: env.scheme,
            host: "*",
          },
        ],
        category: ["BROWSABLE", "DEFAULT"],
      },
    ],
  },
  web: {
    bundler: "metro",
    output: "static",
    favicon: "./assets/images/favicon.png",
  },
  plugins: [
    "expo-asset",
    "expo-router",
    "expo-sqlite",
    "./plugins/with-notification-listener",
    "./plugins/with-receipt-ocr",
    ["react-native-google-mobile-ads", { androidAppId: "ca-app-pub-3558723775560947~6469523549" }],
    [
      "expo-image-picker",
      {
        cameraPermission: "اسمح لمصروفي باستخدام الكاميرا لتصوير إيصالات الشراء.",
        photosPermission: "اسمح لمصروفي باختيار صورة إيصال من صورك.",
      },
    ],
    [
      "expo-splash-screen",
      {
        image: "./assets/images/splash-icon.png",
        imageWidth: 200,
        resizeMode: "contain",
        backgroundColor: "#F7F5EF",
        dark: {
          backgroundColor: "#F7F5EF",
        },
      },
    ],
    [
      "expo-build-properties",
      {
        android: {
          buildArchs: ["armeabi-v7a", "arm64-v8a"],
          minSdkVersion: 24,
        },
      },
    ],
  ],
  experiments: {
    typedRoutes: true,
    reactCompiler: true,
  },
};

export default config;
