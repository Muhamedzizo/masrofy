import { Platform, View } from "react-native";
import Constants from "expo-constants";
import mobileAds, { BannerAd, BannerAdSize } from "react-native-google-mobile-ads";

// Small 320x50 banner, non-personalized. Renders nothing off Android or without a unit id.
const unitId = Constants.expoConfig?.extra?.admobBannerId as string | undefined;
let started = false;

export function AdBanner() {
  if (Platform.OS !== "android" || !unitId) return null;
  if (!started) { started = true; void mobileAds().initialize(); }
  return (
    <View style={{ alignItems: "center", paddingVertical: 4 }}>
      <BannerAd
        unitId={unitId}
        size={BannerAdSize.BANNER}
        requestOptions={{ requestNonPersonalizedAdsOnly: true }}
      />
    </View>
  );
}
