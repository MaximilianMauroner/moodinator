import { readdirSync, readFileSync } from "node:fs";
import { timezoneTestFiles } from "../timezoneTestFiles";

// Any mention of the variable counts, so vi.stubEnv, bracket access and shared helpers are caught too.
const timezoneVariable = /\bTZ\b/;
const exempt = ["__tests__/timezoneTestFiles.ts", "__tests__/config/timezoneTestFiles.test.ts"];

test("exactly the files that touch the TZ variable run in their own processes", () => {
  const found = readdirSync("__tests__", { recursive: true, encoding: "utf8" })
    .map((file) => `__tests__/${file.replaceAll("\\", "/")}`)
    .filter((file) => /\.[cm]?[jt]sx?$/.test(file) && !exempt.includes(file))
    .filter((file) => timezoneVariable.test(readFileSync(file, "utf8")));

  expect(found.sort()).toEqual([...timezoneTestFiles].sort());
  // Listing a shared helper would leave its callers in threads, so set the time zone in the test file itself.
  expect(timezoneTestFiles.filter((file) => !/\.test\.tsx?$/.test(file))).toEqual([]);
});
