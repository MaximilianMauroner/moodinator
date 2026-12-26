/**
 * Keeps the seven Material Symbols fonts (6.8 MB) out of the Android app.
 *
 * Every expo-router layout pulls in the native tabs code. On Android, one file
 * there imports expo-symbols, which brings the fonts. It runs only for a
 * NativeTabs.Trigger icon with an `md` name, and Moodinator does not use native
 * tabs. That single import gets an empty module. All other imports of
 * expo-symbols resolve normally.
 *
 * If native tabs with `md` icons are added, remove this override. Until then
 * such an icon throws when it renders, in development too.
 *
 * __tests__/config/iconFonts.test.ts checks the assumptions about expo-router.
 */
const CONVERTER = "/expo-router/build/native-tabs/utils/materialIconConverter.android.js";

function withoutMaterialSymbols(resolveRequest) {
  return (context, moduleName, platform) => {
    if (
      platform === "android" &&
      moduleName === "expo-symbols" &&
      context.originModulePath.replaceAll("\\", "/").endsWith(CONVERTER)
    ) {
      return { type: "empty" };
    }
    return (resolveRequest ?? context.resolveRequest)(context, moduleName, platform);
  };
}

module.exports = { CONVERTER, withoutMaterialSymbols };
