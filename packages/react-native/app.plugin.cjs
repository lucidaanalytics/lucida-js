// Expo config plugin. Native linking is done by autolinking (podspec + android/build.gradle), so this only sets safe defaults.
// `@expo/config-plugins` is an optional peer: it is loaded lazily and the plugin is a no-op without it.
let plugins;
try {
  plugins = require("@expo/config-plugins");
} catch {
  plugins = null;
}

// Play Install Referrer (Android install attribution) is declared in android/build.gradle; the iOS AdServices
// framework is weak-linked by the Swift module (`canImport(AdServices)`), so no project edits are required.
// `wearOs`: adds what the Wear OS relay needs to the app, play-services-wearable (Google's SDK licence) and the listener.
const WEAR_DEPENDENCY = 'implementation "com.google.android.gms:play-services-wearable:18.2.0"';
const WEAR_SERVICE = "com.lucida.reactnative.LucidaWatchListenerService";

function withWearOs(config) {
  const gradle = plugins.withAppBuildGradle(config, (c) => {
    if (!c.modResults.contents.includes("play-services-wearable")) {
      c.modResults.contents += `\ndependencies {\n    ${WEAR_DEPENDENCY}\n}\n`;
    }
    return c;
  });
  return plugins.withAndroidManifest(gradle, (c) => {
    const app = c.modResults.manifest.application[0];
    app.service = (app.service || []).filter((s) => s.$["android:name"] !== WEAR_SERVICE);
    app.service.push({
      $: { "android:name": WEAR_SERVICE, "android:exported": "true" },
      "intent-filter": [
        {
          action: [{ $: { "android:name": "com.google.android.gms.wearable.DATA_CHANGED" } }],
          data: [{ $: { "android:scheme": "wear", "android:host": "*", "android:pathPrefix": "/lucida/event/" } }],
        },
      ],
    });
    return c;
  });
}

module.exports = function withLucida(config, props) {
  if (!plugins) return config;
  return plugins.createRunOncePlugin(
    (c) => (props && props.wearOs ? withWearOs(c) : c),
    "@lucida-analytics/react-native",
    require("./package.json").version,
  )(config, props);
};
