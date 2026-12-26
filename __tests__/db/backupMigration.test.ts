import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createMockDb } from "./mockClient";
import { exportMoods, importMoods, previewImportMoods } from "../../db/moods/importExport";

const mockDb = createMockDb();
vi.mock("../../db/client", () => ({ getDb: async () => mockDb }));

const fs = vi.hoisted(() => ({
  files: new Map<string, string | Uint8Array>(),
  denied: new Set<string>(),
  copy: vi.fn(),
  move: vi.fn(),
  publish: vi.fn(),
  remove: vi.fn(),
}));

const cache = "file:///cache/MoodinatorBackups/";
const docs = "file:///documents/MoodinatorBackups/";
const name = "moodinator-backup-2026-10-01.json";
const original = '[{"timestamp":1790812800000,"mood":3}]';
const other = '[{"timestamp":1790812800000,"mood":4}]';

function read(uri: string) {
  const contents = fs.files.get(uri);
  if (contents === undefined) throw new Error("Missing file");
  if (fs.denied.has(uri)) throw new Error("Permission denied");
  return typeof contents === "string" ? contents : new TextDecoder("utf-8", { fatal: true }).decode(contents);
}

vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));
vi.mock("expo", () => ({
  requireNativeModule: () => ({ excludeFromBackup: async () => {}, moveWithoutReplacing: fs.publish }),
}));
vi.mock("../../db/db", () => ({ exportMoods: async () => other }));
vi.mock("expo-file-system/legacy", () => ({
  documentDirectory: "file:///documents/",
  cacheDirectory: "file:///cache/",
  EncodingType: { UTF8: "utf8", Base64: "base64" },
  getInfoAsync: async (uri: string) => ({
    exists: uri === docs || uri === cache || fs.files.has(uri), size: fs.files.get(uri)?.length,
  }),
  readDirectoryAsync: async (dir: string) =>
    [...fs.files.keys()].filter((uri) => uri.startsWith(dir)).map((uri) => uri.slice(dir.length)),
  readAsStringAsync: async (uri: string, options?: { encoding: string }) => {
    if (options?.encoding === "base64" && !fs.denied.has(uri)) return Buffer.from(fs.files.get(uri)!).toString("base64");
    return read(uri);
  },
  writeAsStringAsync: async (uri: string, value: string) => { fs.files.set(uri, value); },
  moveAsync: fs.move,
  copyAsync: fs.copy,
  deleteAsync: fs.remove,
}));

async function launch() {
  vi.resetModules();
  return import("../../db/backup");
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-10T12:00:00Z"));
  fs.files.clear();
  fs.denied.clear();
  fs.files.set(cache + name, original);
  // Expo legacy removes the destination even when the source has disappeared.
  fs.copy.mockImplementation(async ({ from, to }) => {
    fs.files.delete(to);
    fs.files.set(to, read(from));
  });
  fs.move.mockImplementation(async ({ from, to }) => {
    fs.files.delete(to);
    fs.files.set(to, read(from));
    fs.files.delete(from);
  });
  fs.publish.mockImplementation(async (from: string, to: string) => {
    if (fs.files.has(to)) throw new Error("Destination exists");
    fs.files.set(to, read(from));
    fs.files.delete(from);
  });
  fs.remove.mockImplementation(async (uri: string) => { fs.files.delete(uri); });
});

afterEach(() => { vi.useRealTimers(); });

describe("legacy iOS cache migration", () => {
  it.each(["list", "write"])("shares one migration with a concurrent %s", async (operation) => {
    const app = await launch();
    const results = await Promise.allSettled([
      app.getBackupInfo(), operation === "list" ? app.getBackupInfo() : app.createBackup(),
    ]);
    expect(fs.files.get(docs + name)).toBe(original);
    expect(results.map((result) => result.status)).toEqual(["fulfilled", "fulfilled"]);
    expect(fs.copy).toHaveBeenCalledOnce();
    expect(fs.move).not.toHaveBeenCalled();
  });

  it("never publishes a truncated temporary copy and retries after restart", async () => {
    fs.copy.mockImplementationOnce(async ({ to }) => { fs.files.set(to, original.slice(0, 2)); });
    await expect((await launch()).getBackupInfo()).rejects.toThrow();
    expect(fs.files.get(cache + name)).toBe(original);
    expect(fs.files.has(docs + name)).toBe(false);
    expect(fs.publish).not.toHaveBeenCalled();
    expect((await (await launch()).getBackupInfo()).count).toBe(1);
    expect(read(docs + name)).toBe(original);
  });

  it("leaves the source and a late destination intact, then retries with a suffix", async () => {
    fs.publish.mockImplementationOnce(async (_from, to) => {
      fs.files.set(to, other);
      throw new Error("Destination exists");
    });
    const app = await launch();
    await expect(app.getBackupInfo()).rejects.toThrow("Destination exists");
    expect(read(docs + name)).toBe(other);
    expect(read(cache + name)).toBe(original);
    expect((await app.getBackupInfo()).count).toBe(2);
    expect(read(docs + name.replace(".json", " (1).json"))).toBe(original);
  });

  it("recovers a partial destination from an earlier version without listing the fragment", async () => {
    fs.files.set(docs + name, original.slice(0, 2));
    const info = await (await launch()).getBackupInfo();
    expect(info.files.map((file) => read(docs + file.filename))).toEqual([original]);
    expect([...fs.files.values()]).toContain(original.slice(0, 2));
  });

  it("keeps different same-name contents, even if a suffix is occupied", async () => {
    fs.files.set(docs + name, other);
    fs.files.set(docs + name.replace(".json", " (1).json"), "[]");
    const info = await (await launch()).getBackupInfo();
    expect(info.count).toBe(3);
    expect(read(docs + name)).toBe(other);
    expect(read(docs + name.replace(".json", " (2).json"))).toBe(original);
  });

  it("does not overwrite a migrated copy when writing on the same UTC day", async () => {
    vi.setSystemTime(new Date("2026-10-01T12:00:00Z"));
    expect(await (await launch()).createBackup()).toMatchObject({ success: true });
    expect(read(docs + name)).toBe(original);
    expect(read(docs + name.replace(".json", " (1).json"))).toBe(other);
  });

  it("recognizes a published copy after interruption before source removal", async () => {
    fs.files.set(docs + name, other);
    fs.files.set(docs + name.replace(".json", " (1).json"), original);
    expect((await (await launch()).getBackupInfo()).count).toBe(2);
    expect(fs.files.has(cache + name)).toBe(false);
    expect(fs.copy).not.toHaveBeenCalled();
  });

  it("blocks retention until the verified source can be retired", async () => {
    fs.files.set(docs + name, original);
    fs.remove.mockRejectedValueOnce(new Error("Cannot retire source"));
    const app = await launch();
    await expect(app.cleanupOldBackups()).rejects.toThrow("Cannot retire source");
    expect(read(cache + name)).toBe(original);
    expect(read(docs + name)).toBe(original);
    expect(await app.cleanupOldBackups()).toBe(0);
    expect(fs.files.has(cache + name)).toBe(false);
  });

  it("does not resurrect a retained cache source after cleanup and restart", async () => {
    fs.move.mockRejectedValue(new Error("legacy move unavailable"));
    for (let day = 2; day <= 9; day++) {
      fs.files.set(docs + name.replace("01.json", `0${day}.json`), other);
    }
    expect(await (await launch()).cleanupOldBackups()).toBe(1);
    expect((await (await launch()).getBackupInfo()).count).toBe(8);
    expect(fs.files.has(docs + name)).toBe(false);
  });
});

describe("isolated unreadable iOS backups", () => {
  const healthy = name.replace("01.json", "02.json");
  const globe = '[{"timestamp":1790812800000,"mood":3,"note":"🌍"}]';
  const cut = Buffer.from(globe).subarray(0, Buffer.byteLength(globe.split('🌍')[0]) + 2);

  it.each(["cache", "destination", "multiple"])("keeps listing and writing after restart with damage in %s", async (scenario) => {
    fs.files.set(docs + healthy, other);
    fs.files.set(cache + name, scenario === "cache" ? "[{" : globe);
    if (scenario !== "cache") fs.files.set(docs + name, cut);
    if (scenario === "multiple") {
      fs.files.set(cache + healthy, "[{");
      fs.files.set(docs + name.replace("01.json", "03.json"), "{");
    }
    for (let launchNumber = 0; launchNumber < 2; launchNumber++) {
      const app = await launch();
      const info = await app.getBackupInfo();
      expect(info.files.map((file) => file.filename)).toContain(healthy);
      for (const file of info.files) {
        const contents = read(docs + file.filename);
        expect(previewImportMoods(contents)).toEqual({ entryCount: 1 });
        expect(await importMoods(contents)).toMatchObject({ imported: 1 });
      }
      const before = await exportMoods();
      await expect(importMoods("[{")).rejects.toThrow();
      expect(await exportMoods()).toBe(before);
      expect(info.files.some((file) => file.filename === name)).toBe(false);
      expect(info.damagedCount).toBe(scenario === "multiple" ? 3 : 1);
      expect(await app.createBackup()).toMatchObject({ success: true });
      if (scenario === "cache") expect(read(cache + name)).toBe("[{");
      else {
        expect(fs.files.get(docs + name)).toEqual(cut);
        expect(read(docs + name.replace(".json", " (1).json"))).toBe(globe);
      }
    }
    if (scenario === "multiple") {
      for (let day = 11; day <= 19; day++) fs.files.set(docs + name.replace("01.json", `${day}.json`), other);
      await (await launch()).cleanupOldBackups();
      expect(fs.files.get(docs + name)).toEqual(cut);
      expect(read(cache + healthy)).toBe("[{");
      expect(read(docs + name.replace("01.json", "03.json"))).toBe("{");
    }
  });

  it("reports a temporary access error separately and retries the same file", async () => {
    fs.files.clear();
    fs.files.set(docs + name, original);
    fs.denied.add(docs + name);
    const app = await launch();
    expect(await app.getBackupInfo()).toMatchObject({ count: 0, damagedCount: 0, unavailableCount: 1 });
    expect(await app.createBackup()).toMatchObject({ success: true });
    fs.denied.clear();
    expect(await app.getBackupInfo()).toMatchObject({ count: 2, unavailableCount: 0 });
  });
});

describe("restore validation during migration and retention", () => {
  function seedEight() {
    fs.files.clear();
    for (let day = 1; day <= 8; day++) {
      fs.files.set(docs + name.replace("01.json", `0${day}.json`), original);
    }
  }

  it.each(['[{"note":"🌍"}]', '[{'])("retains eight restorable copies beside %s", async (invalid) => {
    seedEight();
    const bad = docs + name.replace("01.json", "08.json");
    fs.files.set(bad, invalid);
    const app = await launch();
    expect(await app.createBackup()).toMatchObject({ success: true });
    const info = await app.getBackupInfo();
    expect(read(docs + name)).toBe(original);
    expect(read(bad)).toBe(invalid);
    expect(info).toMatchObject({ count: 8, damagedCount: 1 });
    for (const file of info.files) expect(previewImportMoods(read(docs + file.filename)).entryCount).toBe(1);
    const before = await exportMoods();
    await expect(importMoods(invalid)).rejects.toThrow();
    expect(await exportMoods()).toBe(before);
  });

  it("defers a locked published match and retires only the duplicate after restart", async () => {
    fs.files.set(docs + name, original);
    fs.files.set(docs + name.replace("01.json", "02.json"), other);
    fs.denied.add(docs + name);
    const info = await (await launch()).getBackupInfo();
    expect(fs.copy).not.toHaveBeenCalled();
    expect(read(cache + name)).toBe(original);
    expect(info).toMatchObject({ count: 1, unavailableCount: 1 });
    fs.denied.clear();
    expect(await (await launch()).getBackupInfo()).toMatchObject({ count: 2, unavailableCount: 0 });
    expect(fs.files.has(cache + name)).toBe(false);
    expect(fs.files.size).toBe(2);
  });

  it("preserves a locked copy through retention until it is readable again", async () => {
    seedEight();
    fs.denied.add(docs + name);
    const app = await launch();
    expect(await app.createBackup()).toMatchObject({ success: true });
    expect(await app.getBackupInfo()).toMatchObject({ count: 8, unavailableCount: 1 });
    fs.denied.clear();
    expect(await app.getBackupInfo()).toMatchObject({ count: 9, unavailableCount: 0 });
    expect(await app.cleanupOldBackups()).toBe(1);
    expect((await app.getBackupInfo()).count).toBe(8);
  });

  it("never moves or retires a cache array with an invalid entry", async () => {
    const invalid = '[{"mood":3}]';
    fs.files.set(cache + name, invalid);
    expect(await (await launch()).getBackupInfo()).toMatchObject({ count: 0, damagedCount: 1 });
    expect(read(cache + name)).toBe(invalid);
    expect(fs.copy).not.toHaveBeenCalled();
  });
});
