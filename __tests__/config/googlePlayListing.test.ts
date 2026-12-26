import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const listingPath = "docs/release/google-play/store-listing.md";
const assetRoot = "assets/store/google-play";
const publicContactPaths = [
  "README.md",
  "PRIVACY_POLICY.md",
  "TERMS_OF_SERVICE.md",
  "src/app/settings/about.tsx",
  "src/app/settings/privacy-policy.tsx",
  "src/app/settings/terms-of-service.tsx",
  listingPath,
];

function readPngMetadata(path: string) {
  const png = readFileSync(path);
  expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");

  return {
    width: png.readUInt32BE(16),
    height: png.readUInt32BE(20),
    colorType: png[25],
    size: statSync(path).size,
  };
}

describe("Google Play listing package", () => {
  it("keeps required copy within Play limits and includes release guardrails", () => {
    const listing = readFileSync(listingPath, "utf8");
    const onboarding = readFileSync(
      "src/features/onboarding/content.ts",
      "utf8"
    );
    const shortDescription = listing.match(
      /## Short description\n\n([^\n]+)/
    )?.[1];
    const fullDescription = listing.match(
      /## Full description\n\n([\s\S]*?)\n## Release notes/
    )?.[1];
    const releaseNotes = listing.match(
      /## Release notes\n\n([\s\S]*?)\n## App access and reviewer instructions/
    )?.[1];

    expect(shortDescription).toBeDefined();
    expect(shortDescription!.length).toBeLessThanOrEqual(80);
    expect(fullDescription).toBeDefined();
    expect(fullDescription!.length).toBeLessThanOrEqual(4_000);
    expect(releaseNotes).toBeDefined();
    expect(releaseNotes!.length).toBeLessThanOrEqual(500);
    expect(fullDescription).toContain(
      "Moodinator is not a medical device and does not diagnose, treat, cure, or prevent any medical condition. Consult a healthcare professional for medical advice, diagnosis, or treatment."
    );
    for (const publicContactPath of publicContactPaths) {
      const surface = readFileSync(publicContactPath, "utf8");
      expect(surface).toContain("support.moodinator@lab4code.com");
      expect(surface).not.toContain("lab4code.dev@gmail.com");
    }
    expect(listing).toContain(
      "Target audience: Ages 13–15, 16–17, and 18+"
    );
    expect(listing).toContain(
      "No Moodinator account, sign-in, subscription, or access credential is required."
    );
    expect(listing).toContain(
      "App lock is optional and disabled on a fresh install."
    );
    expect(listing).toContain("Mental and behavioral health");
    expect(listing).toContain("Data Safety: Optional data collection, no sharing");
    expect(fullDescription).toMatch(/database that Moodinator encrypts/);
    expect(fullDescription).toContain("Problem reports are optional");
    expect(listing).toMatch(/No preconfigured PIN is\s+supplied\./);
    expect(onboarding).toContain("Your working data is stored locally.");
    expect(onboarding).toContain("You control exports and backups.");
    expect(onboarding).not.toContain("All your data stays on your device.");
  });

  it("includes upload-ready icon and feature-graphic files", () => {
    const icon = readPngMetadata(join(assetRoot, "icon-512.png"));
    const featureGraphic = readPngMetadata(
      join(assetRoot, "feature-graphic-1024x500.png")
    );

    expect(icon).toMatchObject({ width: 512, height: 512, colorType: 2 });
    expect(featureGraphic).toMatchObject({
      width: 1024,
      height: 500,
      colorType: 2,
    });
    expect(icon.size).toBeLessThan(1_048_576);
    expect(featureGraphic.size).toBeLessThan(15_728_640);
  });

  it("keeps historical captures separate and validates a complete replacement set", () => {
    const historical = readdirSync(join(assetRoot, "historical"))
      .filter((name) => name.endsWith(".png")).sort();
    expect(historical).toEqual([
      "01-home.png", "02-detailed-entry.png", "03-data-export.png",
      "04-quick-entry.png", "05-history-insights.png",
    ]);

    const current = readdirSync(join(assetRoot, "screenshots"))
      .filter((name) => name.endsWith(".png")).sort();
    const expectedCurrent = [
      "01-home.png", "02-quick-entry.png", "03-history.png",
      "04-insights.png", "05-data-export.png",
    ];
    expect(current.length === 0 || current.join() === expectedCurrent.join()).toBe(true);

    for (const screenshotPath of [
      ...historical.map((name) => join(assetRoot, "historical", name)),
      ...current.map((name) => join(assetRoot, "screenshots", name)),
    ]) {
      const screenshot = readPngMetadata(screenshotPath);
      expect(screenshot.width).toBeGreaterThanOrEqual(320);
      expect(screenshot.height).toBeGreaterThan(screenshot.width);
      expect(screenshot.height).toBeLessThanOrEqual(3_840);
      expect(screenshot.height).toBeLessThanOrEqual(screenshot.width * 2);
      expect(screenshot.colorType).toBe(2);
      expect(screenshot.size).toBeLessThan(8_388_608);
    }
  });
});
