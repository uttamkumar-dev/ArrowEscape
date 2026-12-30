document.addEventListener('deviceready', async () => {
  try {
    if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.AdMob) {
      const { AdMob } = window.Capacitor.Plugins;
      await AdMob.initialize({ initializeForTesting: true });
    }
  } catch (e) {
    console.warn("AdMob skipped:", e);
  }
}, false);
