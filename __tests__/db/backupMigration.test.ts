import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fs = vi.hoisted(() => ({
  files: new Map<string, string>(),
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
  return contents;
}

vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));
vi.mock("expo", () => ({
  requireNativeModule: () => ({ excludeFromBackup: async () => {}, moveWithoutReplacing: fs.publish }),
}));
vi.mock("../../db/db", () => ({ exportMoods: async () => other }));
vi.mock("expo-file-system/legacy", () => ({
  documentDirectory: "file:///documents/",
  cacheDirectory: "file:///cache/",
  EncodingType: { UTF8: "utf8" },
  getInfoAsync: async (uri: string) => ({
    exists: uri === docs || uri === cache || fs.files.has(uri), size: fs.files.get(uri)?.length,
  }),
  readDirectoryAsync: async (dir: string) =>
    [...fs.files.keys()].filter((uri) => uri.startsWith(dir)).map((uri) => uri.slice(dir.length)),
  readAsStringAsync: async (uri: string) => read(uri),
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
