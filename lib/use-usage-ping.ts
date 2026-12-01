import { useEffect } from "react";
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import * as Crypto from "expo-crypto";
import { getStatsBaseUrl } from "@/lib/stats";

export const INSTALL_ID_KEY = "masrofy.anonInstallId";
const LAST_PING_KEY = "masrofy.lastUsagePing";
const DAY_MS = 24 * 60 * 60 * 1000;

export async function getInstallId(): Promise<string> {
  let id = await AsyncStorage.getItem(INSTALL_ID_KEY);
  if (!id) {
    id = Crypto.randomUUID();
    await AsyncStorage.setItem(INSTALL_ID_KEY, id);
  }
  return id;
}

/**
 * Anonymous usage counter. At most once a day it sends: a random id made on this phone,
 * the app version and the build number. Nothing else: no name, phone number, SMS,
 * notification or expense data. Does nothing unless a stats URL was set at build time.
 */
export function useUsagePing() {
  useEffect(() => {
    if (Platform.OS !== "android") return;
    const base = getStatsBaseUrl();
    if (!base) return;
    void (async () => {
      try {
        const last = Number((await AsyncStorage.getItem(LAST_PING_KEY)) ?? 0);
        if (Date.now() - last < DAY_MS) return;
        const id = await getInstallId();
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        try {
          const res = await fetch(`${base}/ping`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              id,
              version: Constants.expoConfig?.version ?? "",
              build: Number(Constants.nativeBuildVersion ?? Constants.expoConfig?.android?.versionCode ?? 0),
            }),
            signal: controller.signal,
          });
          if (res.ok) await AsyncStorage.setItem(LAST_PING_KEY, String(Date.now()));
        } finally {
          clearTimeout(timer);
        }
      } catch {
        // The counter must never affect the app.
      }
    })();
  }, []);
}
