# Moodinator

A local-first mood tracking app built with Expo and React Native. Mood data stays on the device unless you choose to export, share, copy, or back it up.

## Development

Prerequisites: Node 24 (`.node-version`) and pnpm 11.16.0 (`packageManager` in `package.json`).

```bash
pnpm install --frozen-lockfile
pnpm run verify      # Lint, typecheck, unit/QA tests, Android release & color-token checks; needs no network
pnpm run doctor      # Expo Doctor; needs the network
pnpm test            # Run the Vitest suite once
pnpm run test:watch  # Watch the Vitest suite
pnpm run android     # Native Android build
pnpm run ios         # Native iOS build
```

Do not open a browser for normal app verification.

### Isolated native QA

```bash
QA_WORKSPACE="$(pnpm run qa:prepare | tee /dev/stderr | sed -n 's/^QA workspace: //p')"
cd "$QA_WORKSPACE"
pnpm install --frozen-lockfile
MOODINATOR_VARIANT=qa MOODINATOR_QA_PREPARE_NATIVE=1 pnpm exec expo prebuild --platform android --clean
pnpm run qa:seal-native
# Without QA_ABI, a release build compiles native code for all four ABIs. Use your emulator's serial.
QA_ABI="$(adb -s emulator-5554 shell getprop ro.product.cpu.abi | tr -d '\r')"
ORG_GRADLE_PROJECT_reactNativeArchitectures="${QA_ABI:?start the emulator first}" MOODINATOR_VARIANT=qa pnpm exec expo run:android --variant release --device
pnpm run qa:smoke emulator-5554 --out /tmp/moodinator-native-smoke-current
```

`pnpm run qa:encryption` accepts only an APK built with `x86_64`.

## Legal & Contact

- [Privacy Policy](./PRIVACY_POLICY.md)
- [Terms of Service](./TERMS_OF_SERVICE.md)
- Support: support.moodinator@lab4code.com
- License: [MIT](./LICENSE)
