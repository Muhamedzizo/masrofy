import { requireOptionalNativeModule } from "expo-modules-core";

export type NotificationSource = string;
export type TransactionDirection = "outgoing" | "incoming";

export type NotificationCandidate = {
  id: string;
  source: NotificationSource;
  direction?: TransactionDirection;
  amountPiasters: number;
  timestamp: number;
  description?: string;
  possibleDuplicate?: boolean;
};

export type PendingSmsReview = {
  id: string;
  sender: string;
  source: string;
  timestamp: number;
  message: string;
  amountSuggestions: number[];
};

export type LaunchableApp = { packageName: string; label: string };
export type ConfiguredNotificationApp = {
  packageName: string;
  source: string;
  label: string;
};
export type SmsSenderSource = {
  sender: string;
  source: string;
  label: string;
};

export const PAYMENT_SOURCES: ReadonlyArray<{
  value: NotificationSource;
  label: string;
  packageName: string;
}> = [
  {
    value: "instapay",
    label: "إنستا باي",
    packageName: "com.egyptianbanks.instapay",
  },
  {
    value: "vodafone",
    label: "فودافون كاش",
    packageName: "com.emeint.android.myservices",
  },
  { value: "fawry", label: "myFawry", packageName: "com.fawry.myfawry" },
];

interface MasrofyNotificationsNativeModule {
  recognizeReceipt(imageUri: string): Promise<string>;
  getNotificationAccessEnabled(): Promise<boolean>;
  getListenerConnected(): Promise<boolean>;
  openAppBatterySettings(): Promise<void>;
  openNotificationAccessSettings(): Promise<void>;
  setNotificationSources(sources: NotificationSource[]): Promise<void>;
  setConfiguredNotificationApps(encoded: string): Promise<void>;
  setSmsSenderSources(encoded: string): Promise<void>;
  listLaunchableApps(): Promise<LaunchableApp[]>;
  getSmsPermissionGranted(): Promise<boolean>;
  requestSmsPermission(): Promise<unknown>;
  drainPendingCandidates(): Promise<NotificationCandidate[]>;
  acknowledgeCandidates(ids: string[]): Promise<void>;
  drainPendingSmsReviews(): Promise<PendingSmsReview[]>;
  getPendingSmsReviewOverflowCount(): Promise<number>;
  clearPendingSmsReviewOverflowCount(): Promise<void>;
  resolvePendingSmsReview(
    id: string,
    direction: TransactionDirection,
    amountPiasters: number,
    rememberTemplate: boolean,
  ): Promise<boolean>;
  dismissPendingSmsReview(id: string): Promise<boolean>;
}

function getNativeModule(): MasrofyNotificationsNativeModule | null {
  try {
    return requireOptionalNativeModule<MasrofyNotificationsNativeModule>(
      "MasrofyNotifications",
    );
  } catch {
    return null;
  }
}

export async function recognizeReceipt(imageUri: string): Promise<string> {
  const nativeModule = getNativeModule();
  if (!nativeModule) throw new Error("مسح الإيصالات يحتاج نسخة Android المثبتة من التطبيق.");
  return nativeModule.recognizeReceipt(imageUri);
}

export async function getNotificationAccessEnabled(): Promise<boolean> {
  try {
    return (await getNativeModule()?.getNotificationAccessEnabled()) ?? false;
  } catch {
    return false;
  }
}

export async function getListenerConnected(): Promise<boolean> {
  try { return (await getNativeModule()?.getListenerConnected()) ?? false; } catch { return false; }
}
export async function openAppBatterySettings(): Promise<void> {
  try { await getNativeModule()?.openAppBatterySettings(); } catch { /* Android-only helper */ }
}
export async function openNotificationAccessSettings(): Promise<void> {
  try {
    await getNativeModule()?.openNotificationAccessSettings();
  } catch {
    // A missing native module should not break the rest of the application.
  }
}

export async function setNotificationSources(
  sources: NotificationSource[],
): Promise<void> {
  try {
    await getNativeModule()?.setNotificationSources(sources);
  } catch {
    // Selection still remains in local app settings.
  }
}

export async function setConfiguredNotificationApps(
  apps: ConfiguredNotificationApp[],
): Promise<void> {
  try {
    await getNativeModule()?.setConfiguredNotificationApps(JSON.stringify(apps));
  } catch {
    // A missing native module is safe in web/Expo Go.
  }
}

export async function setSmsSenderSources(
  senders: SmsSenderSource[],
): Promise<void> {
  try {
    await getNativeModule()?.setSmsSenderSources(JSON.stringify(senders));
  } catch {
    // A missing native module is safe in web/Expo Go.
  }
}

export async function listLaunchableApps(): Promise<LaunchableApp[]> {
  try {
    const apps = await getNativeModule()?.listLaunchableApps();
    if (!Array.isArray(apps)) return [];
    return apps.filter(
      (item): item is LaunchableApp =>
        typeof item?.packageName === "string" &&
        typeof item?.label === "string" &&
        item.label.trim().length > 0,
    );
  } catch {
    return [];
  }
}

export async function getSmsPermissionGranted(): Promise<boolean> {
  try {
    return (await getNativeModule()?.getSmsPermissionGranted()) ?? false;
  } catch {
    return false;
  }
}

export async function requestSmsPermission(): Promise<boolean> {
  try {
    const response = await getNativeModule()?.requestSmsPermission();
    if (typeof response === "boolean") return response;
    if (response && typeof response === "object") {
      const info = response as Record<string, unknown>;
      return info.granted === true || info.status === "granted";
    }
    return await getSmsPermissionGranted();
  } catch {
    return false;
  }
}

export async function drainPendingCandidates(): Promise<NotificationCandidate[]> {
  try {
    const candidates = await getNativeModule()?.drainPendingCandidates();
    if (!Array.isArray(candidates)) return [];
    return candidates.filter(
      (candidate): candidate is NotificationCandidate =>
        typeof candidate?.id === "string" &&
        typeof candidate.source === "string" &&
        /^[A-Za-z0-9_.:-]{1,80}$/.test(candidate.source) &&
        (typeof candidate.direction === "undefined" ||
          candidate.direction === "outgoing" ||
          candidate.direction === "incoming") &&
        (typeof candidate.possibleDuplicate === "undefined" ||
          typeof candidate.possibleDuplicate === "boolean") &&
        Number.isInteger(candidate.amountPiasters) &&
        candidate.amountPiasters > 0 &&
        Number.isFinite(candidate.timestamp) &&
        (typeof candidate.description === "undefined" ||
          (typeof candidate.description === "string" &&
            candidate.description.trim().length > 0 &&
            candidate.description.length <= 48 &&
            !/[\u0000-\u001f\u007f]/.test(candidate.description))),
    );
  } catch {
    return [];
  }
}

export async function acknowledgeCandidates(ids: string[]): Promise<void> {
  try {
    await getNativeModule()?.acknowledgeCandidates(ids);
  } catch {
    // A missing native module should not break callers.
  }
}

export async function drainPendingSmsReviews(): Promise<PendingSmsReview[]> {
  try {
    const items = await getNativeModule()?.drainPendingSmsReviews();
    if (!Array.isArray(items)) return [];
    return items.filter(
      (item): item is PendingSmsReview =>
        typeof item?.id === "string" && /^[a-f0-9]{64}$/.test(item.id) &&
        typeof item.sender === "string" && item.sender.length > 0 && item.sender.length <= 80 &&
        typeof item.source === "string" && /^[A-Za-z0-9_.:-]{1,80}$/.test(item.source) &&
        Number.isFinite(item.timestamp) && item.timestamp > 0 &&
        typeof item.message === "string" && item.message.length > 0 && item.message.length <= 2000 &&
        Array.isArray(item.amountSuggestions) &&
        item.amountSuggestions.length <= 8 &&
        item.amountSuggestions.every((amount) => Number.isInteger(amount) && amount > 0),
    );
  } catch {
    return [];
  }
}

export async function getPendingSmsReviewOverflowCount(): Promise<number> {
  try {
    const count = await getNativeModule()?.getPendingSmsReviewOverflowCount();
    return Number.isInteger(count) && (count ?? 0) > 0 ? count! : 0;
  } catch {
    return 0;
  }
}

export async function clearPendingSmsReviewOverflowCount(): Promise<void> {
  try {
    await getNativeModule()?.clearPendingSmsReviewOverflowCount();
  } catch {
    // A missing native module should not break callers.
  }
}

export async function resolvePendingSmsReview(
  id: string,
  direction: TransactionDirection,
  amountPiasters: number,
  rememberTemplate: boolean,
): Promise<boolean> {
  if (!/^[a-f0-9]{64}$/.test(id) ||
    (direction !== "outgoing" && direction !== "incoming") ||
    !Number.isInteger(amountPiasters) || amountPiasters <= 0) return false;
  try {
    return (await getNativeModule()?.resolvePendingSmsReview(
      id, direction, amountPiasters, rememberTemplate,
    )) === true;
  } catch {
    return false;
  }
}

export async function dismissPendingSmsReview(id: string): Promise<boolean> {
  if (!/^[a-f0-9]{64}$/.test(id)) return false;
  try {
    return (await getNativeModule()?.dismissPendingSmsReview(id)) === true;
  } catch {
    return false;
  }
}
