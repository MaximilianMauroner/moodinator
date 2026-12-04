const { defineConfig } = require("eslint/config");
const expoConfig = require("eslint-config-expo/flat");
const moodinatorPlugin = require("./scripts/eslint-moodinator-plugin");

const FORBIDDEN_NETWORK_PACKAGES = [
  "axios",
  "got",
  "ky",
  "superagent",
  "@sentry/*",
  "posthog*",
  "mixpanel*",
  "amplitude*",
  "@amplitude/*",
  "@react-native-firebase/*",
  "expo-analytics*",
];

module.exports = defineConfig([
  expoConfig.map((config) => config.files?.includes("**/*.ts")
    ? { ...config, files: [...config.files, "**/*.mts"] }
    : config),
  {
    ignores: [
      "node_modules/**",
      "android/**",
      "ios/**",
      "dist/**",
      "build/**",
      "coverage/**",
    ],
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    plugins: {
      moodinator: moodinatorPlugin,
    },
    rules: {
      "moodinator/no-nativewind-shadow": "error",
      "moodinator/no-ui-emoji": "error",
      "no-restricted-imports": ["error", {
        patterns: [{
          group: FORBIDDEN_NETWORK_PACKAGES,
          message: "Moodinator is local-first: do not add analytics, telemetry, or external HTTP client libraries.",
        }],
      }],
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/components/ui/PrivateModal.tsx", "src/components/ui/PrivateDateTimePicker.tsx"],
    rules: {
      "no-restricted-imports": ["error", {
        paths: [{
          name: "react-native",
          importNames: ["Modal"],
          message: "Use PrivateModal. A React Native Modal stays above the App Lock screen.",
        }, {
          name: "@react-native-community/datetimepicker",
          importNames: ["default"],
          message: "Use PrivateDateTimePicker. Its Android dialog stays above the App Lock screen.",
        }],
        patterns: [{
          group: FORBIDDEN_NETWORK_PACKAGES,
          message: "Moodinator is local-first: do not add analytics, telemetry, or external HTTP client libraries.",
        }],
      }],
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: [
      "src/services/**",
      "src/qa/**",
      "src/app/_layout.tsx",
      "src/lib/entryTimezone.ts",
      "src/components/ui/PrivateModal.tsx",
      "src/components/ui/PrivateDateTimePicker.tsx",
    ],
    rules: {
      "no-restricted-imports": ["error", {
        paths: [{
          name: "react-native",
          importNames: ["Modal"],
          message: "Use PrivateModal. A React Native Modal stays above the App Lock screen.",
        }, {
          name: "@react-native-community/datetimepicker",
          importNames: ["default"],
          message: "Use PrivateDateTimePicker. Its Android dialog stays above the App Lock screen.",
        }],
        patterns: [{
          group: ["@db/*", "!@db/types", "**/db/*", "!**/db/types"],
          message: "Go through src/services/* or useMoodsStore instead of importing db modules directly in UI code.",
        }, {
          group: FORBIDDEN_NETWORK_PACKAGES,
          message: "Moodinator is local-first: do not add analytics, telemetry, or external HTTP client libraries.",
        }],
      }],
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: [
      "src/shared/state/moodsStore.ts",
      "src/services/moodEntryWorkflow.ts",
      "src/services/moodService.ts",
    ],
    plugins: {
      moodinator: moodinatorPlugin,
    },
    rules: {
      "moodinator/no-direct-mood-writes": "error",
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/services/reportService.ts"],
    rules: {
      "no-restricted-globals": ["error", {
        name: "fetch",
        message: "Moodinator is local-first. Network requests are only permitted in src/services/reportService.ts.",
      }, {
        name: "XMLHttpRequest",
        message: "Moodinator is local-first. Network requests are only permitted in src/services/reportService.ts.",
      }, {
        name: "WebSocket",
        message: "Moodinator is local-first. Network requests are only permitted in src/services/reportService.ts.",
      }, {
        name: "EventSource",
        message: "Moodinator is local-first. Network requests are only permitted in src/services/reportService.ts.",
      }],
    },
  },
]);
