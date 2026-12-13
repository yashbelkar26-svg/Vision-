# Framed clone (Android)

A working rebuild of [Framed](https://shootframed.com/)'s core loop for Android:
**Scan → Shoot → Develop → contact sheet**. Clean-room — no code, assets, copy or
branding from the original.

## Stack

- Expo SDK 58 / React Native 0.88 / TypeScript
- `expo-camera` for the viewfinder and capture
- `expo-media-library` to save, `expo-sharing` to share
- `@react-native-async-storage/async-storage` for the contact sheet (swapped for SQLite later)

## Run

```sh
npm install
npx expo start          # dev server, Expo Go or a dev build
```

## Build the APK on this phone

```sh
npx expo prebuild -p android
cd android && ./gradlew assembleRelease
# android/app/build/outputs/apk/release/app-release.apk
```

Or through the phone toolchain: `adev ./gradlew assembleRelease`.

## Layout

```
App.tsx                  shell: tabs + capture/develop/detail overlays, persistence
app/screens/S01..S09     the nine screens from replica/recon.md
app/components/          shared components (design system)
app/data/photoService.ts data layer: photos, looks, edit sessions
app/theme/tokens.ts      design tokens (replica/design/tokens.json)
replica/                 recon map, architecture, schema, design tokens, screenshots
```

## What is honest about this build

- **Scan** is a heuristic guide (move left / hold / move up …), not a trained
  model. The contract is one function; drop an on-device model behind it.
- **Develop** stores the look, grain, halation and light leak as metadata and
  previews them as overlays. Baking them into pixels needs a native shader pass.
- Photos never leave the device.

See `replica/features.csv` for the feature matrix and what is still `no`/`partial`.
