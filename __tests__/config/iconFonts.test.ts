import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { createRequire } from "node:module";
import { ESLint } from "eslint";
import { beforeAll, describe, expect, it, vi } from "vitest";

const require = createRequire(import.meta.url);
const { CONVERTER, withoutMaterialSymbols } = require("../../scripts/metro-material-symbols.js");
const routerBuild = join(dirname(require.resolve("expo-router/package.json")), "build");
const converterPath = join(routerBuild, "native-tabs/utils/materialIconConverter.android.js");

function routerFilesImporting(pattern: RegExp): string[] {
  return readdirSync(routerBuild, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".js"))
    .filter((file) => pattern.test(readFileSync(join(routerBuild, file), "utf8")))
    .map((file) => file.replaceAll("\\", "/"));
}

describe("icon fonts", () => {
  const eslint = new ESLint({ overrideConfigFile: "eslint.config.js" });

  async function restrictedImports(code: string, filePath: string) {
    const [result] = await eslint.lintText(code, { filePath });
    return result.messages.filter((message) => message.ruleId === "no-restricted-imports");
  }

  beforeAll(async () => {
    await eslint.calculateConfigForFile("src/components/Sample.tsx");
  }, 30_000);

  // One file for each no-restricted-imports block in eslint.config.js: the last matching block wins.
  it.each(["src/components/Sample.tsx", "src/services/sample.ts", "src/components/ui/PrivateModal.tsx"])(
    "rejects imports that add unused icon fonts in %s",
    async (filePath) => {
      for (const source of [
        "@expo/vector-icons",
        "@expo/vector-icons/Feather",
        "@expo/vector-icons/build/Feather",
        "expo-router/unstable-native-tabs",
      ]) {
        expect(await restrictedImports(`import { X } from "${source}";\nexport const x = X;\n`, filePath), source)
          .toHaveLength(1);
      }
      for (const source of ["@expo/vector-icons/Ionicons", "@expo/vector-icons/MaterialIcons"]) {
        expect(await restrictedImports(`import X from "${source}";\nexport const x = X;\n`, filePath), source)
          .toEqual([]);
      }
    }
  );

  it("leaves out expo-symbols only for expo-router's Android native tab icons", () => {
    const resolved = { type: "sourceFile", filePath: "/resolved.js" };
    const upstream = vi.fn(() => resolved);
    const resolve = withoutMaterialSymbols(undefined);
    const from = (originModulePath: string) => ({ originModulePath, resolveRequest: upstream });

    expect(resolve(from(converterPath), "expo-symbols", "android")).toEqual({ type: "empty" });
    expect(upstream).not.toHaveBeenCalled();

    expect(resolve(from(converterPath), "expo-symbols", "ios")).toBe(resolved);
    expect(resolve(from(converterPath), "./icon", "android")).toBe(resolved);
    expect(resolve(from("/app/src/components/ui/IconSymbol.tsx"), "expo-symbols", "android")).toBe(resolved);
  });

  it("is active in metro.config.js", () => {
    const { resolveRequest } = require("../../metro.config.js").resolver;
    const context = { originModulePath: converterPath, resolveRequest: vi.fn() };
    expect(resolveRequest(context, "expo-symbols", "android")).toEqual({ type: "empty" });
  });

  it("imports expo-symbols at runtime only in the iOS icon component", () => {
    const files = readdirSync("src", { recursive: true, encoding: "utf8" })
      .filter((file) => /\.tsx?$/.test(file))
      .filter((file) => /import (?!type\b)[^;]*? from ["']expo-symbols|require\(["']expo-symbols/
        .test(readFileSync(join("src", file), "utf8")))
      .map((file) => file.replaceAll("\\", "/"));
    expect(files).toEqual(["components/ui/IconSymbol.ios.tsx"]);
  });

  it("uses a resolver that was configured before it", () => {
    const configured = vi.fn(() => ({ type: "empty" }));
    const context = { originModulePath: "/app/index.js", resolveRequest: vi.fn() };
    withoutMaterialSymbols(configured)(context, "react", "android");
    expect(configured).toHaveBeenCalledWith(context, "react", "android");
    expect(context.resolveRequest).not.toHaveBeenCalled();
  });

  // If an Expo upgrade fails here, check whether screens now need Material Symbols before changing the override.
  it("matches how the installed expo-router reaches Material Symbols", () => {
    expect(converterPath.replaceAll("\\", "/").endsWith(CONVERTER)).toBe(true);
    expect(routerFilesImporting(/(?:require\(|from )["'](?:expo-symbols|@expo-google-fonts\/material-symbols)/))
      .toEqual([relative(routerBuild, converterPath).replaceAll("\\", "/")]);
    expect(routerFilesImporting(/require\(["'][^"']*materialIconConverter/))
      .toEqual(["native-tabs/NativeTabTrigger.js"]);
  });
});
