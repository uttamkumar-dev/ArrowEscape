window.AdManager = {
  isReady: false,
  bannerId: 'ca-app-pub-3940256099942544/6300978111',
  interstitialId: 'ca-app-pub-3940256099942544/1033173712',
  rewardedId: 'ca-app-pub-3940256099942544/5224354917',
  async init() {
    try {
      if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.AdMob) {
        const { AdMob } = window.Capacitor.Plugins;
        await AdMob.initialize({ initializeForTesting: true });
        this.isReady = true;
        this.showBanner();
        this.prepareInterstitial();
        this.prepareRewarded();
      }
    } catch (e) {}
  },
  async showBanner() {
    if (!this.isReady) return;
    try { await window.Capacitor.Plugins.AdMob.showBanner({ adId: this.bannerId, adSize: 'ADAPTIVE_BANNER', position: 'BOTTOM_CENTER', isTesting: true }); } catch (e) {}
  },
  async prepareInterstitial() {
    if (!this.isReady) return;
    try { await window.Capacitor.Plugins.AdMob.prepareInterstitial({ adId: this.interstitialId, isTesting: true }); } catch (e) {}
  },
  async showInterstitial() {
    if (!this.isReady) return;
    try { await window.Capacitor.Plugins.AdMob.showInterstitial(); this.prepareInterstitial(); } catch (e) { this.prepareInterstitial(); }
  },
  async prepareRewarded() {
    if (!this.isReady) return;
    try { await window.Capacitor.Plugins.AdMob.prepareRewardedVideoAd({ adId: this.rewardedId, isTesting: true }); } catch (e) {}
  },
  showRewarded(onReward) {
    if (!this.isReady) {
      const m = document.getElementById('adSimModal'), t = document.getElementById('adSimTimer');
      m.classList.remove('hidden'); let s = 3; t.textContent = s;
      const iv = setInterval(() => { s--; t.textContent = s; if (s <= 0) { clearInterval(iv); m.classList.add('hidden'); onReward(); } }, 1000);
      return;
    }
    (async () => {
      try {
        const { AdMob } = window.Capacitor.Plugins; let ok = false;
        const l1 = await AdMob.addListener('onRewardedVideoAdReward', () => { ok = true; });
        const l2 = await AdMob.addListener('onRewardedVideoAdDismissed', () => { l1.remove(); l2.remove(); this.prepareRewarded(); if (ok) onReward(); });
        await AdMob.showRewardedVideoAd();
      } catch (e) { this.prepareRewarded(); onReward(); }
    })();
  }
};
document.addEventListener('deviceready', () => window.AdManager.init(), false);
window.addEventListener('load', () => setTimeout(() => { if (!window.AdManager.isReady) window.AdManager.init(); }, 1000));
