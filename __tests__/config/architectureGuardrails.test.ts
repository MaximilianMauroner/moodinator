import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ESLint } from "eslint";
import { beforeAll, describe, expect, it } from "vitest";
import { CURRENT_MOOD_SCALE_SNAPSHOT } from "../../domain/moodScale";
import { moodScale } from "@/constants/moodScale";
import {
  compareMoodChange,
  getMoodTrendDirection,
  isBetterMoodRating,
  sortMoodRatingsBestFirst,
} from "@/constants/moodScaleInterpretation";

function listSourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) return listSourceFiles(fullPath);
    return /\.tsx?$/.test(entry.name) ? [fullPath] : [];
  });
}

const eslint = new ESLint({ overrideConfigFile: "eslint.config.js" });

async function lintSnippet(code: string, filePath: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages.map((message) => `${message.ruleId}: ${message.message}`);
}

describe("architecture guardrails (executable replacements for AGENTS.md prose)", () => {
  beforeAll(async () => {
    await eslint.calculateConfigForFile("src/components/SampleCard.tsx");
  }, 30_000);

  it("enforces no NativeWind shadow-* utility classes in JSX className", async () => {
    const violations = await lintSnippet(
      `import { View } from "react-native";\nexport function Card() { return <View className="p-4 shadow-md bg-white" />; }\n`,
      "src/components/SampleCard.tsx"
    );
    expect(violations.some((msg) => msg.includes("moodinator/no-nativewind-shadow"))).toBe(true);

    const conditionalViolations = await lintSnippet(
      `import { View } from "react-native";\nexport function Card({ on }: { on: boolean }) { return <View className={on ? "dark:shadow-lg" : "p-2"} />; }\n`,
      "src/components/SampleCard.tsx"
    );
    expect(conditionalViolations.some((msg) => msg.includes("moodinator/no-nativewind-shadow"))).toBe(true);

    const clean = await lintSnippet(
      `import { View } from "react-native";\nexport function Card() { return <View className="p-4" style={{ shadowColor: "#000", elevation: 2 }} />; }\n`,
      "src/components/SampleCard.tsx"
    );
    expect(clean.filter((msg) => msg.includes("moodinator/no-nativewind-shadow"))).toEqual([]);
  });

  it("enforces Ionicons instead of emojis in UI code", async () => {
    const violations = await lintSnippet(
      `import { Text } from "react-native";\nexport function Badge() { return <Text>😊 Happy</Text>; }\n`,
      "src/components/SampleBadge.tsx"
    );
    expect(violations.some((msg) => msg.includes("moodinator/no-ui-emoji"))).toBe(true);

    const clean = await lintSnippet(
      `import { Text } from "react-native";\nexport function Badge() { return <Text>Happy</Text>; }\n`,
      "src/components/SampleBadge.tsx"
    );
    expect(clean.filter((msg) => msg.includes("moodinator/no-ui-emoji"))).toEqual([]);
  });

  it("blocks UI files from importing db modules directly while allowing @db/types", async () => {
    const violations = await lintSnippet(
      `import { insertMoodEntry } from "@db/db";\nexport const fn = insertMoodEntry;\n`,
      "src/components/BadDbCaller.tsx"
    );
    expect(violations.some((msg) => msg.includes("no-restricted-imports") && msg.includes("src/services"))).toBe(true);

    const clean = await lintSnippet(
      `import type { MoodEntry } from "@db/types";\nexport type Item = MoodEntry;\n`,
      "src/components/GoodTypeCaller.tsx"
    );
    expect(clean.filter((msg) => msg.includes("no-restricted-imports"))).toEqual([]);
  });

  it("blocks direct moodService write calls outside useMoodsStore", async () => {
    const violations = await lintSnippet(
      `import { moodService } from "@/services/moodService";\nexport function save() { return moodService.create({ mood: 3 }); }\n`,
      "src/components/BadWriter.tsx"
    );
    expect(violations.some((msg) => msg.includes("moodinator/no-direct-mood-writes"))).toBe(true);

    const cleanRead = await lintSnippet(
      `import { moodService } from "@/services/moodService";\nexport function read() { return moodService.getLastEntry(); }\n`,
      "src/components/GoodReader.tsx"
    );
    expect(cleanRead.filter((msg) => msg.includes("moodinator/no-direct-mood-writes"))).toEqual([]);
  });

  it("blocks network globals outside src/services/reportService.ts", async () => {
    const violations = await lintSnippet(
      `export function ping() { return fetch("https://example.com"); }\n`,
      "src/features/insights/BadNet.ts"
    );
    expect(violations.some((msg) => msg.includes("no-restricted-globals"))).toBe(true);

    const allowed = await lintSnippet(
      `export function ping() { return fetch("https://example.com"); }\n`,
      "src/services/reportService.ts"
    );
    expect(allowed.filter((msg) => msg.includes("no-restricted-globals"))).toEqual([]);
  });

  it("keeps problem reports isolated from mood database and store modules", () => {
    const reportSource = readFileSync("src/services/reportService.ts", "utf8");
    expect(reportSource).not.toMatch(/from\s+["'](?:@db|\.\.?\/.*db|@\/shared\/state\/moodsStore|@\/services\/moodService)/);
    expect(reportSource).toContain('credentials: "omit"');
  });

  it("keeps analytics, telemetry, and advertising packages out of package.json", () => {
    const pkg = JSON.parse(readFileSync("package.json", "utf8")) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const allDeps = [
      ...Object.keys(pkg.dependencies ?? {}),
      ...Object.keys(pkg.devDependencies ?? {}),
    ];
    const forbidden = /(sentry|posthog|mixpanel|amplitude|firebase|analytics|admob|bugsnag|datadog|segment)/i;
    expect(allDeps.filter((dep) => forbidden.test(dep))).toEqual([]);
  });

  it("locks the inverted 0..10 mood scale invariant (0 Elated best, 10 Emergency worst)", () => {
    expect(CURRENT_MOOD_SCALE_SNAPSHOT).toEqual({
      version: 1,
      min: 0,
      max: 10,
      lowerIsBetter: true,
    });
    expect(moodScale[0]?.value).toBe(0);
    expect(moodScale[0]?.label).toBe("Elated");
    expect(moodScale[10]?.value).toBe(10);
    expect(moodScale[10]?.label).toBe("Emergency");
    expect(isBetterMoodRating(0, 10)).toBe(true);
    expect(isBetterMoodRating(10, 0)).toBe(false);
    expect([8, 1, 5].sort(sortMoodRatingsBestFirst)).toEqual([1, 5, 8]);
    expect(getMoodTrendDirection(-1)).toBe("down");
    expect(getMoodTrendDirection(1)).toBe("up");
    expect(compareMoodChange(-1)).toBe("better");
    expect(compareMoodChange(1)).toBe("worse");
    expect(compareMoodChange(0.05)).toBe("similar");
  });

  it("has no broken docs/*.md references in source comments", () => {
    const broken: string[] = [];
    for (const root of ["src", "db", "domain"]) {
      for (const file of listSourceFiles(root)) {
        const text = readFileSync(file, "utf8");
        for (const match of text.matchAll(/\bdocs\/[A-Za-z0-9._/-]+\.md\b/g)) {
          if (!existsSync(match[0])) {
            broken.push(`${file} -> ${match[0]}`);
          }
        }
      }
    }
    expect(broken).toEqual([]);
  });
});
