# Changelog

## 0.1.1

- Apple TV and Android TV with `react-native-tvos`: the peer range accepts `0.88.2-0`, `Platform.isTV` is passed through, and replay is off on Apple TV. Requires `@lucida-analytics/react-native` 0.2.6, which also fixes storage on Expo SDK 54+.

## 0.1.0

- First release: `LucidaProvider` and `createClient` with Expo defaults (expo-file-system storage, AppState, app.json version, platform, native module in builds), Expo Go support without replay, `./router` for Expo Router screens, and the config plugin as `@lucida-analytics/expo`.
