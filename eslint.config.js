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

// Each icon set ships its own font. The barrel loads all 15 sets at launch and adds all 19 fonts to the app.
const RESTRICTED_ICON_PATHS = [{
  name: "@expo/vector-icons",
  message: "Import the set directly: import Ionicons from \"@expo/vector-icons/Ionicons\".",
}, {
  name: "expo-router/unstable-native-tabs",
  message: "metro.config.js leaves out the Material Symbols fonts that native tabs use on Android. Read scripts/metro-material-symbols.js first.",
}];
const RESTRICTED_ICON_PATTERN = {
  group: ["@expo/vector-icons/*", "!@expo/vector-icons/Ionicons", "!@expo/vector-icons/MaterialIcons"],
  message: "This icon set would add another font to the app. Use Ionicons, or MaterialIcons through IconSymbol.",
};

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
        paths: RESTRICTED_ICON_PATHS,
        patterns: [RESTRICTED_ICON_PATTERN, {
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
        paths: [...RESTRICTED_ICON_PATHS, {
          name: "react-native",
          importNames: ["Modal"],
          message: "Use PrivateModal. A React Native Modal stays above the App Lock screen.",
        }, {
          name: "@react-native-community/datetimepicker",
          importNames: ["default"],
          message: "Use PrivateDateTimePicker. Its Android dialog stays above the App Lock screen.",
        }],
        patterns: [RESTRICTED_ICON_PATTERN, {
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
        paths: [...RESTRICTED_ICON_PATHS, {
          name: "react-native",
          importNames: ["Modal"],
          message: "Use PrivateModal. A React Native Modal stays above the App Lock screen.",
        }, {
          name: "@react-native-community/datetimepicker",
          importNames: ["default"],
          message: "Use PrivateDateTimePicker. Its Android dialog stays above the App Lock screen.",
        }],
        patterns: [RESTRICTED_ICON_PATTERN, {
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
