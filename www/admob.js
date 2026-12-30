// Google AdMob Bridge (Capacitor Community AdMob)
const ADMOB_CONFIG = {
  // Replace with your real AdMob IDs from AdMob Dashboard before store release!
  appId: "ca-app-pub-3940256099942544~3347511713",
  rewardedId: "ca-app-pub-3940256099942544/5224354917",
  interstitialId: "ca-app-pub-3940256099942544/1033173712",
  isTesting: true
};

let levelsCompletedCount = 0;

async function initAdMob() {
  try {
    const { AdMob } = window.Capacitor.Plugins;
    if (!AdMob) return;
    await AdMob.initialize({ testingDevices: [], initializeForTesting: ADMOB_CONFIG.isTesting });
    await AdMob.prepareRewardVideoAd({ adId: ADMOB_CONFIG.rewardedId, isTesting: ADMOB_CONFIG.isTesting });
    await AdMob.prepareInterstitial({ adId: ADMOB_CONFIG.interstitialId, isTesting: ADMOB_CONFIG.isTesting });
  } catch (e) { console.log("Browser preview mode (AdMob active in APK)"); }
}

async function showRewardedAd(onReward) {
  try {
    const { AdMob } = window.Capacitor.Plugins;
    if (AdMob) {
      await AdMob.showRewardVideoAd();
      onReward();
      AdMob.prepareRewardVideoAd({ adId: ADMOB_CONFIG.rewardedId, isTesting: ADMOB_CONFIG.isTesting });
      return;
    }
  } catch (e) {}
  // Fallback simulation in browser
  onReward();
}

async function maybeShowInterstitial() {
  levelsCompletedCount++;
  if (levelsCompletedCount % 3 !== 0) return; // Show every 3rd level
  try {
    const { AdMob } = window.Capacitor.Plugins;
    if (AdMob) {
      await AdMob.showInterstitial();
      AdMob.prepareInterstitial({ adId: ADMOB_CONFIG.interstitialId, isTesting: ADMOB_CONFIG.isTesting });
    }
  } catch (e) {}
}

window.addEventListener("DOMContentLoaded", initAdMob);
