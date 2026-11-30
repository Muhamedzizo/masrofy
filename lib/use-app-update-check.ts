import { useEffect, useRef } from "react";
import { Alert, AppState, Linking, Platform } from "react-native";
import Constants from "expo-constants";

type UpdateManifest = {
  version: string;
  versionCode: number;
  releaseNotes?: string;
  downloadUrl: string;
};

const MIN_CHECK_INTERVAL_MS = 5 * 60 * 1000;

export function useAppUpdateCheck() {
  const lastCheckAt = useRef(0);
  const promptedBuild = useRef<number | null>(null);

  useEffect(() => {
    if (Platform.OS !== "android") return;

    const checkForUpdate = async () => {
      const now = Date.now();
      if (now - lastCheckAt.current < MIN_CHECK_INTERVAL_MS) return;
      lastCheckAt.current = now;

      const currentBuild = Number(
        Constants.nativeBuildVersion ?? Constants.expoConfig?.android?.versionCode ?? 0,
      );
      if (!Number.isFinite(currentBuild) || currentBuild <= 0) return;

      const manifestUrl = Constants.expoConfig?.extra?.updateManifestUrl;
      if (typeof manifestUrl !== "string" || !manifestUrl.startsWith("https://")) return;

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10_000);
      try {
        const response = await fetch(`${manifestUrl}${manifestUrl.includes("?") ? "&" : "?"}t=${now}`, {
          headers: { Accept: "application/json" },
          signal: controller.signal,
        });
        if (!response.ok) return;
        const release = (await response.json()) as Partial<UpdateManifest>;
        if (
          typeof release.version !== "string" ||
          typeof release.versionCode !== "number" ||
          !Number.isInteger(release.versionCode) ||
          typeof release.downloadUrl !== "string" ||
          !release.downloadUrl.startsWith("https://")
        ) return;
        if (release.versionCode <= currentBuild || promptedBuild.current === release.versionCode) return;

        promptedBuild.current = release.versionCode;
        const details = [
          `الإصدار ${release.version} متاح الآن.`,
          typeof release.releaseNotes === "string" ? release.releaseNotes : "",
          "سيطلب Android موافقتك قبل تثبيت التحديث.",
        ].filter(Boolean).join("\n\n");

        Alert.alert("تحديث جديد لمصروفي", details, [
          { text: "لاحقًا", style: "cancel" },
          {
            text: "تنزيل التحديث",
            onPress: () => {
              void Linking.openURL(release.downloadUrl!).catch(() => {
                Alert.alert("تعذّر فتح رابط التنزيل", "حاول مرة أخرى بعد التأكد من اتصال الإنترنت.");
              });
            },
          },
        ]);
      } catch {
        // Network errors should not prevent the user from opening or using the app.
      } finally {
        clearTimeout(timeout);
      }
    };

    void checkForUpdate();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void checkForUpdate();
    });
    return () => subscription.remove();
  }, []);
}
