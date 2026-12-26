import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { execFileSync, spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { runInNewContext } from "node:vm";

// A git hook exports GIT_DIR. Without this, the temporary repositories below commit into the pushed repository.
for (const name of Object.keys(process.env)) {
  if (name.startsWith("GIT_")) delete process.env[name];
}

const require = createRequire(import.meta.url);
const { qaBuildCommand, resolveQaEmulator } = require("../scripts/build-native-qa.js");
const {
  QA_SOURCE_METADATA,
  readPreparedSourceSha,
  sealPreparedNativeSource,
  writePreparedSourceMetadata,
} = require("../scripts/qa-source-provenance.js");
const { prepareNativeQa } = require("../scripts/prepare-native-qa.js");
const {
  applyNativeStressEditMutations,
  combinedFilterExpectation,
  createQaFixture,
  fixtureIdentity,
  nativeStressEditNote,
} = require("../scripts/generate-qa-fixtures.js");
const {
  COORDINATION_PHASES,
  coordinationRemainingMs,
  createUndoCoordination,
  transitionUndoCoordination,
} = require("../scripts/native-qa-coordination.js");
const {
  assertInstalledQaBuild,
  combineOperationalErrors,
  evidenceStatus,
  isToolUnavailable,
  launchQaApp,
  packageIsDebuggable,
  requirePreparedSourceSha,
} = require("../scripts/native-qa-common.js");
const {
  assertCoordinationPassed,
  entryIdentityCounts,
  entrySelectors,
  isExactlyOneRestoredEntry,
  captureEntryIdentity,
  runMaestro,
  waitForDeletedEntryWithUndo,
  waitForEntryIdentity,
  waitForExactEntry,
  waitForRestorationEvidence,
} = require("../scripts/native-qa-runner.js");
const {
  findNodes,
  findNodeByContentDescription,
  findNodeByTestId,
  findNodeByTestIdPrefix,
  findNodeByText,
  nodeMatches,
  nodeCenter,
  parseGfxInfo,
  parseMemInfo,
  parseUiHierarchy,
  returnFromDataSettings,
  selectDownloadFixture,
} = require("../scripts/native-ui.js");
const {
  assertInstalledQaBuild: stressInstalledBuildGuard,
  captureDeviceProfile,
  captureText,
  importCompletionTimeoutMs,
  materializeCycle,
  materializeFilter,
  measurementProtocol,
  measurementProtocolHash,
  normalizedWorkloadManifest,
  normalizedWorkloadHash,
  normalizeDisplayState,
  pageBoundaryIds,
  parseDeviceProfile,
  prepareEvidenceDirectory: prepareStressEvidenceDirectory,
  settleImportedHistory,
  startTrace,
  stopTrace,
  summarizeRunEvidence,
  validateStressComparison,
} = require("../scripts/run-native-stress.js");
const {
  animationValueForState,
  createMatrixFixture,
  isAbsentSettingValue,
  prepareEvidenceDirectory: prepareMatrixEvidenceDirectory,
  restoreTheme,
  themeValueForState,
} = require("../scripts/run-native-matrix.js");
const {
  createTimezoneFixture,
  evaluateTimezoneObservations,
  evaluateTimezoneResult,
  labelContainsRecordedDateTime,
  prepareEvidenceDirectory: prepareTimezoneEvidenceDirectory,
  recordedLabelFromNode,
  recordedDateTimeExpectation,
  requestRuntimeTimeZone,
  selectRuntimeTimeZone,
  setRuntimeTimeZone,
  timezoneEntryMatcher,
  timezoneEntryTestId,
  verifyRequestedTimeZone,
} = require("../scripts/run-native-timezone.js");
const {
  prepareEvidenceDirectory: prepareSmokeEvidenceDirectory,
} = require("../scripts/run-native-smoke.js");
const {
  createRecoveryProgressTracker,
  recoveryDeadlineRemaining,
  recoveryReadTimeout,
} = require("../scripts/native-encryption-progress.js");

const hierarchy = `
  <hierarchy rotation="0">
    <node index="0" text="Undo" resource-id="com.lab4code.moodinator.qa:id/undo-delete"
      content-desc="Undo delete" class="android.widget.Button" clickable="true"
      enabled="true" visible-to-user="true" bounds="[10,20][110,80]" />
    <node index="1" text="Undo" resource-id="com.lab4code.moodinator.qa:id/undo-delete-disabled"
      content-desc="Undo delete" class="android.widget.Button" clickable="true"
      enabled="false" visible-to-user="true" bounds="[10,90][110,150]" />
    <node index="2" text="Undo" resource-id="com.lab4code.moodinator.qa:id/undo-delete-hidden"
      content-desc="Undo delete" class="android.widget.Button" clickable="true"
      enabled="true" visible-to-user="false" bounds="[10,160][110,220]" />
    <node index="3" text="QA &amp; synthetic" resource-id="com.lab4code.moodinator.qa:id/mood-entry-actions-51"
      content-desc="Actions for Neutral entry" enabled="true" visible-to-user="true"
      bounds="[100,200][200,300]" />
  </hierarchy>`;

test("native export recovery progress is monotonic and bounded to known phases", () => {
  const tracker = createRecoveryProgressTracker("native-export-interruption-many-rows");
  assert.deepEqual(tracker.observe("launch"), { changed: true, complete: false });
  assert.deepEqual(tracker.observe("launch"), { changed: false, complete: false });
  assert.deepEqual(tracker.observe("running:native-export-interruption-many-rows:first-verification"), {
    changed: true, complete: false,
  });
  assert.deepEqual(tracker.observe("running:native-export-interruption-many-rows:second-verification"), {
    changed: true, complete: false,
  });
  assert.deepEqual(tracker.observe("complete"), { changed: true, complete: true });
  assert.throws(() => tracker.observe("launch"), /moved backwards/);
  assert.throws(
    () => createRecoveryProgressTracker("native-export-interruption-many-rows").observe("running:other"),
    /Unexpected native recovery progress/,
  );
});

test("native export recovery deadlines reject a read that finishes at or after either boundary", () => {
  assert.equal(recoveryDeadlineRemaining(59_999, 180_000, 60_000), 1);
  assert.equal(recoveryDeadlineRemaining(60_000, 180_000, 60_000), 0);
  assert.equal(recoveryDeadlineRemaining(62_000, 180_000, 60_000), 0);
  assert.equal(recoveryDeadlineRemaining(179_999, 180_000, 240_000), 1);
  assert.equal(recoveryDeadlineRemaining(180_000, 180_000, 240_000), 0);
  assert.equal(recoveryReadTimeout(59_999, 180_000, 60_000), 1);
  assert.equal(recoveryReadTimeout(60_000, 180_000, 60_000), null);
  assert.equal(recoveryReadTimeout(179_999, 180_000, 240_000), 1);
  assert.equal(recoveryReadTimeout(180_000, 180_000, 240_000), null);
});

// Model each ADB command taking 300 ms without starting a subprocess or
// charging host scheduling delays to the hierarchy deadline.
function simulatedHierarchyAdb({ readStatus = 0 } = {}) {
  let now = 1000;
  const calls = [];
  const module = { exports: {} };
  const source = readFileSync(new URL("../scripts/native-ui.js", import.meta.url), "utf8");
  runInNewContext(source, {
    module,
    Date: { now: () => now },
    require(specifier) {
      if (specifier !== "node:child_process") return require(specifier);
      return {
        spawnSync(adb, args, { timeout }) {
          calls.push({ adb, args: [...args], timeout });
          now += Math.min(300, timeout);
          if (timeout < 300) return { error: new Error("spawnSync adb ETIMEDOUT") };
          if (args.includes("cat")) return { status: readStatus, stdout: readStatus ? "" : hierarchy };
          return { status: 0, stdout: "" };
        },
      };
    },
  }, { filename: "native-ui.js" });
  return { calls, dumpUiHierarchy: module.exports.dumpUiHierarchy };
}

test("reads the Android hierarchy from a device-local dump file", () => {
  const { calls, dumpUiHierarchy } = simulatedHierarchyAdb();
  const xml = dumpUiHierarchy("emulator-5554", { adbPath: "fake-adb", timeoutMs: 1000 });
  assert.equal(parseUiHierarchy(xml).length, 4);
  const path = calls[0].args.at(-1);
  assert.match(path, /^\/data\/local\/tmp\/moodinator-ui-hierarchy-[0-9a-f-]{36}\.xml$/);
  const target = ["-s", "emulator-5554"];
  assert.deepEqual(calls, [
    { adb: "fake-adb", args: [...target, "shell", "uiautomator", "dump", "--compressed", path], timeout: 1000 },
    { adb: "fake-adb", args: [...target, "exec-out", "cat", path], timeout: 700 },
    { adb: "fake-adb", args: [...target, "shell", "rm", "-f", path], timeout: 400 },
  ]);
});

test("a dump that creates no fresh hierarchy fails closed", () => {
  const { calls, dumpUiHierarchy } = simulatedHierarchyAdb({ readStatus: 1 });
  assert.throws(() => dumpUiHierarchy("emulator-5554", { timeoutMs: 1000 }), /exec-out cat .* exited 1/);
  assert.deepEqual(calls.map(({ args }) => args[3]), ["uiautomator", "cat", "rm"]);
});

test("dump and read share one hierarchy timeout budget", () => {
  const { calls, dumpUiHierarchy } = simulatedHierarchyAdb();
  assert.throws(() => dumpUiHierarchy("emulator-5554", { timeoutMs: 500 }), /ETIMEDOUT/);
  assert.equal(calls.length, 2);
  assert.ok(calls[0].args.includes("uiautomator"));
  assert.ok(calls[1].args.includes("cat"));
  assert.deepEqual(calls.map(({ timeout }) => timeout), [500, 200]);
});

const timezoneHierarchy = `
  <hierarchy rotation="0">
    <node index="0" resource-id="com.lab4code.moodinator.qa:id/mood-entry-stable-1700000000000"
      class="android.view.View" enabled="true" visible-to-user="true" bounds="[0,0][400,240]" />
    <node index="1" text="6" resource-id="com.lab4code.moodinator.qa:id/mood-entry-1700000000000"
      content-desc="Mood 6, November 14, 2023 at 10:13 PM" class="android.widget.Button"
      clickable="true" enabled="true" visible-to-user="true" bounds="[10,20][390,220]" />
  </hierarchy>`;

function exactEntryHierarchy({ hiddenDuplicate = false, visible = true } = {}) {
  const nodes = [];
  const append = (visibility, enabled = true) => {
    const attributes = `enabled="${enabled}" visible-to-user="${visibility}"`;
    nodes.push(`<node index="${nodes.length}" resource-id="com.lab4code.moodinator.qa:id/mood-entry-stable-123" ${attributes} bounds="[0,0][400,240]" />`);
    nodes.push(`<node index="${nodes.length}" text="QA exact" resource-id="com.lab4code.moodinator.qa:id/mood-entry-note-123" ${attributes} bounds="[0,0][300,80]" />`);
    nodes.push(`<node index="${nodes.length}" text="6" resource-id="com.lab4code.moodinator.qa:id/mood-entry-rating-123" ${attributes} bounds="[0,0][80,80]" />`);
  };
  if (visible) append("true");
  if (hiddenDuplicate) append("false");
  return `<hierarchy>${nodes.join("")}</hierarchy>`;
}

function completeEntryHierarchy({ energy = 6, metadataVisible = true } = {}) {
  const metadataVisibility = metadataVisible ? "true" : "false";
  return `<hierarchy>
    <node resource-id="app:id/mood-entry-stable-123" visible-to-user="true" enabled="true" />
    <node text="QA exact" resource-id="app:id/mood-entry-note-123" visible-to-user="true" enabled="true" />
    <node text="6" resource-id="app:id/mood-entry-rating-123" visible-to-user="true" enabled="true" />
    <node resource-id="app:id/mood-entry-offset-123-330" visible-to-user="${metadataVisibility}" enabled="true" bounds="[0,0][0,0]" />
    <node resource-id="app:id/mood-entry-scale-123-1-0-10-true" visible-to-user="${metadataVisibility}" enabled="true" bounds="[0,0][0,0]" />
    <node resource-id="app:id/mood-entry-energy-123-${energy}" visible-to-user="${metadataVisibility}" enabled="true" bounds="[0,0][0,0]" />
    <node resource-id="app:id/mood-entry-emotion-123-Happy-positive-null" visible-to-user="${metadataVisibility}" enabled="true" bounds="[0,0][0,0]" />
    <node resource-id="app:id/mood-entry-emotion-count-123-1" visible-to-user="${metadataVisibility}" enabled="true" bounds="[0,0][0,0]" />
    <node resource-id="app:id/mood-entry-context-123-Home" visible-to-user="${metadataVisibility}" enabled="true" bounds="[0,0][0,0]" />
    <node resource-id="app:id/mood-entry-context-count-123-1" visible-to-user="${metadataVisibility}" enabled="true" bounds="[0,0][0,0]" />
  </hierarchy>`;
}

const diagnosticMemory = `
 Dalvik Heap:                   12,288       8,000
 Native Heap:                   34,560      20,000
 Java Heap:                     46,848      28,000
 TOTAL PSS:                    123,456      98,765
 TOTAL                         123456 kB
`;

const diagnosticGfx = `
Total frames rendered: 120
Janky frames: 9 (7.50%)
Missed Vsync: 2
High input latency: 1
Slow UI thread: 3
Slow bitmap uploads: 4
Slow issue draw commands: 5
`;

test("parses native nodes and resolves exact selectors without assuming the package prefix", () => {
  const nodes = parseUiHierarchy(hierarchy);
  assert.equal(nodes.length, 4);
  assert.equal(findNodeByTestId(nodes, "undo-delete")?.text, "Undo");
  assert.equal(findNodeByTestIdPrefix(nodes, "mood-entry-actions-")?.text, "QA & synthetic");
  assert.equal(findNodeByContentDescription(nodes, "Undo delete")?.text, "Undo");
  assert.equal(findNodeByText(nodes, "synthetic", { contains: true })?.text, "QA & synthetic");
  assert.equal(findNodes(nodes, { contentDescription: "Undo delete" }).length, 1);
  assert.equal(findNodes(nodes, { contentDescription: "Undo delete" }, { includeHidden: true }).length, 3);
  assert.equal(findNodes(nodes, {
    allOf: [
      { testId: "mood-entry-actions-51" },
      { text: "QA & synthetic" },
    ],
  }).length, 1);
});

test("derives the tap point from the inspected bounds", () => {
  const node = parseUiHierarchy(hierarchy)[0];
  assert.deepEqual(nodeCenter(node), { x: 60, y: 50 });
  assert.equal(nodeCenter({ bounds: "[0,0][0,10]" }), null);
});

test("native selectors keep their distinct empty and falsey value rules", () => {
  for (const value of [undefined, null, false, 0, ""]) {
    assert.equal(nodeMatches({}, { testId: value }), false);
    assert.equal(nodeMatches({}, { testIdPrefix: value }), false);
    assert.equal(nodeMatches({ text: "Undo" }, { testId: value, text: "Undo" }), true);
  }
  assert.equal(nodeMatches({}, { text: "" }), true);
  assert.equal(nodeMatches({}, { contentDescription: "" }), true);
  assert.equal(nodeMatches({}, { className: undefined }), false);
  assert.equal(nodeMatches({ class: "" }, { className: "" }), true);
  assert.equal(nodeMatches({}, { contains: true }), false);
  assert.equal(nodeMatches({}, { unknown: "Undo" }), false);
});

test("native text comparisons apply contains only when requested", () => {
  const node = { text: "QA & synthetic", "content-desc": "Actions for Neutral entry" };
  assert.equal(nodeMatches(node, { text: "synthetic" }), false);
  assert.equal(nodeMatches(node, { text: "synthetic", contains: true }), true);
  assert.equal(nodeMatches(node, { contentDescription: "Neutral" }), false);
  assert.equal(nodeMatches(node, { contentDescription: "Neutral", contains: true }), true);
  assert.equal(nodeMatches(node, { text: "synthetic", contentDescription: "missing", contains: true }), false);
});

test("native resource IDs normalize the node prefix and keep exact matcher values", () => {
  for (const resourceId of ["undo-delete", "app:id/undo-delete", "outer:id/app:id/undo-delete"]) {
    const node = { "resource-id": resourceId };
    assert.equal(nodeMatches(node, { testId: "undo-delete" }), true);
    assert.equal(nodeMatches(node, { testIdPrefix: "undo-" }), true);
    assert.equal(nodeMatches(node, { testId: "app:id/undo-delete" }), false);
  }
});

test("native composition preserves precedence and function matcher results", () => {
  const node = { text: "Undo", enabled: "false", "visible-to-user": "false" };
  assert.equal(nodeMatches(node, (value) => value.text), "Undo");
  assert.equal(nodeMatches(node, { text: "Undo" }), false);
  assert.equal(nodeMatches(node, { text: "Undo" }, { visibleOnly: false }), true);
  assert.equal(nodeMatches(node, { anyOf: [() => true] }), false);
  assert.equal(nodeMatches(node, { allOf: [] }), false);
  const visible = { text: "Undo" };
  assert.equal(nodeMatches(visible, { allOf: [] }), true);
  assert.equal(nodeMatches(visible, { anyOf: [], allOf: [], text: "Undo" }), false);
  assert.equal(nodeMatches(visible, { anyOf: [{ text: "Undo" }], text: "missing" }), true);
  assert.equal(nodeMatches(visible, { allOf: [{ text: "Undo" }], text: "missing" }), true);
  assert.equal(nodeMatches(visible, { allOf: [{ text: "Undo" }, { text: "missing" }] }), false);
});

test("native switch checks cannot infer checked state from selected", () => {
  const node = { class: "android.widget.Switch", checkable: "true", checked: "true", selected: "false" };
  assert.equal(nodeMatches(node, { className: "android.widget.Switch", checked: true }), true);
  assert.equal(nodeMatches(node, { checked: false }), false);
  assert.equal(nodeMatches({ ...node, checked: undefined }, { checked: false }), false);
  assert.equal(nodeMatches({ ...node, checkable: "false" }, { checked: true }), false);
  assert.equal(nodeMatches({ ...node, checked: undefined }, { checked: true }), false);
  assert.equal(nodeMatches({ ...node, checkable: undefined }, { checked: true }), false);
  assert.equal(nodeMatches({ ...node, checked: "false", selected: "true" }, { checked: false }), true);
  assert.equal(nodeMatches(node, { checked: "true" }), true);
});

test("a typed preset name cannot satisfy the saved-list oracle", () => {
  const matcher = { text: "QA Saved Context", className: "android.widget.TextView" };
  assert.equal(nodeMatches({ text: "QA Saved Context", class: "android.widget.EditText" }, matcher), false);
  assert.equal(nodeMatches({ text: "QA Saved Context", class: "android.widget.TextView" }, matcher), true);
});

test("successful import returns to Settings before a tab journey", async () => {
  const calls = [];
  await returnFromDataSettings("emulator-5554", {
    tapImpl: async (_serial, matcher) => calls.push(["tap", matcher]),
    waitImpl: async (_serial, matcher) => calls.push(["wait", matcher]),
  });
  assert.deepEqual(calls, [
    ["tap", { contentDescription: "Back to settings" }],
    ["wait", { text: "Local privacy" }],
  ]);
  for (const runner of ["stress", "matrix", "timezone"]) {
    const source = readFileSync(new URL(`../scripts/run-native-${runner}.js`, import.meta.url), "utf8");
    const importSuccess = source.indexOf('text: "Import Successful"');
    const dismiss = source.indexOf('text: "OK"', importSuccess);
    const unwind = source.indexOf("await returnFromDataSettings(serial)", dismiss);
    assert.ok(importSuccess >= 0 && dismiss > importSuccess && unwind > dismiss);
  }
});

test("remembered document-picker folders return through Show roots and exact Downloads", async () => {
  const calls = [];
  const roots = { package: "com.google.android.documentsui", "content-desc": "Show roots" };
  await selectDownloadFixture("emulator-5554", "owned-fixture.json", {
    waitImpl: async () => {},
    readImpl: () => [roots],
    tapImpl: (_serial, node) => calls.push(node["content-desc"]),
    waitAndTapImpl: async (_serial, matcher) => calls.push(matcher),
    runAdbImpl: () => { throw new Error("Unexpected Back"); },
  });
  assert.deepEqual(calls, [
    "Show roots",
    { anyOf: [{ text: "Downloads" }, { text: "Download" }] },
    { text: "owned-fixture.json" },
  ]);
});

test("a hidden picker root uses bounded Back without forcing its disabled breadcrumb", async () => {
  const picker = { package: "com.android.documentsui" };
  const disabled = { ...picker, text: "Download", enabled: "false" };
  const parent = { ...picker, text: "Downloads", enabled: "true" };
  const snapshots = [[disabled], [parent]];
  const calls = [];
  await selectDownloadFixture("emulator-5554", "owned-fixture.json", {
    waitImpl: async () => {},
    readImpl: () => snapshots.shift(),
    tapImpl: (_serial, node) => calls.push(node.text),
    waitAndTapImpl: async (_serial, matcher) => calls.push(matcher.text),
    runAdbImpl: (_serial, args) => calls.push(args.at(-1)),
  });
  assert.deepEqual(calls, ["KEYCODE_BACK", "Downloads", "owned-fixture.json"]);
});

test("picker recovery stops if Back closes the picker", async () => {
  let backs = 0;
  const snapshots = [[{ package: "com.android.documentsui" }], [{ package: "com.lab4code.moodinator.qa" }]];
  await assert.rejects(selectDownloadFixture("emulator-5554", "owned-fixture.json", {
    waitImpl: async () => {},
    readImpl: () => snapshots.shift(),
    tapImpl: () => { throw new Error("Unexpected tap outside the picker"); },
    runAdbImpl: () => { backs += 1; },
  }), /document picker closed/);
  assert.equal(backs, 1);
});

test("restoration rejects hidden duplicates and hidden-only stale rows", () => {
  const identity = {
    timestamp: 123,
    note: "QA exact",
    mood: 6,
    selectors: entrySelectors({ timestamp: 123, note: "QA exact", mood: 6 }),
  };
  const visiblePlusHidden = parseUiHierarchy(exactEntryHierarchy({ hiddenDuplicate: true }));
  assert.deepEqual(entryIdentityCounts(visiblePlusHidden, identity), {
    visible: [1, 1, 1],
    hierarchy: [2, 2, 2],
  });
  assert.equal(isExactlyOneRestoredEntry(visiblePlusHidden, identity), false);

  const hiddenOnly = parseUiHierarchy(exactEntryHierarchy({ hiddenDuplicate: true, visible: false }));
  assert.deepEqual(entryIdentityCounts(hiddenOnly, identity), {
    visible: [0, 0, 0],
    hierarchy: [1, 1, 1],
  });
  assert.equal(isExactlyOneRestoredEntry(hiddenOnly, identity), false);
});

test("restoration identity rejects a changed populated entry field", () => {
  const identity = {
    timestamp: 123,
    note: "QA exact",
    mood: 6,
    utcOffsetMinutes: 330,
    emotions: [{ name: "Happy", category: "positive" }],
    contextTags: ["Home"],
    energy: 6,
    moodScale: { version: 1, min: 0, max: 10, lowerIsBetter: true },
  };
  identity.selectors = entrySelectors(identity);
  assert.equal(
    isExactlyOneRestoredEntry(
      parseUiHierarchy(completeEntryHierarchy()),
      identity,
    ),
    true,
  );
  assert.equal(
    isExactlyOneRestoredEntry(
      parseUiHierarchy(completeEntryHierarchy({ energy: 5 })),
      identity,
    ),
    false,
  );
});

test("exact identity inspects zero-footprint metadata in the full hierarchy", () => {
  const target = {
    note: "QA exact",
    mood: 6,
    utcOffsetMinutes: 330,
    emotions: [{ name: "Happy", category: "positive" }],
    contextTags: ["Home"],
    energy: 6,
    moodScale: { version: 1, min: 0, max: 10, lowerIsBetter: true },
  };
  const nodes = parseUiHierarchy(completeEntryHierarchy({ metadataVisible: false }));
  const identity = captureEntryIdentity("emulator-5554", {
    ...target,
    readHierarchyImpl: () => nodes,
  });

  assert.deepEqual(entryIdentityCounts(nodes, identity), {
    visible: [1, 1, 1, 0, 0, 0, 0, 0, 0, 0],
    hierarchy: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
  });
  assert.equal(isExactlyOneRestoredEntry(nodes, identity), true);
});

test("exact identity fails when Android omits required QA metadata", () => {
  const nodes = parseUiHierarchy(completeEntryHierarchy()).filter((node) =>
    !node["resource-id"]?.startsWith("app:id/mood-entry-offset-"));
  assert.throws(() => captureEntryIdentity("emulator-5554", {
    note: "QA exact", mood: 6, captureUtcOffsetMinutes: true,
    readHierarchyImpl: () => nodes,
  }), /Expected exactly one recorded UTC offset/);
});

test("smoke identity captures the entry's recorded UTC offset", () => {
  const identity = captureEntryIdentity("emulator-5554", {
    note: "QA exact",
    mood: 6,
    captureUtcOffsetMinutes: true,
    readHierarchyImpl: () => parseUiHierarchy(completeEntryHierarchy()),
  });
  assert.equal(identity.utcOffsetMinutes, 330);
  assert.deepEqual(identity.selectors[3], { testId: "mood-entry-offset-123-330" });
});

test("timezone observation targets the labeled nested entry Pressable", () => {
  const timestamp = 1700000000000;
  const nodes = parseUiHierarchy(timezoneHierarchy);
  const node = findNodeByTestId(nodes, timezoneEntryTestId(timestamp));
  assert.deepEqual(timezoneEntryMatcher(timestamp), { testId: "mood-entry-1700000000000" });
  assert.equal(recordedLabelFromNode(node), "Mood 6, November 14, 2023 at 10:13 PM");
  assert.equal(findNodeByTestId(nodes, "mood-entry-stable-1700000000000")?.["content-desc"], undefined);
});

test("coordination starts the Undo deadline at delete, not at Maestro launch", () => {
  let state = createUndoCoordination({
    now: 1000,
    undoWindowMs: 5000,
    deleteAbsenceTimeoutMs: 1000,
  });
  state = transitionUndoCoordination(state, "maestro-complete", 1000);
  state = transitionUndoCoordination(state, "target-captured", 1010);
  assert.throws(
    () => transitionUndoCoordination(state, "undo-visible", 1011),
    /Invalid Undo coordination transition/,
  );
  state = transitionUndoCoordination(state, "delete-requested", 2000);
  assert.equal(state.undoDeadline, 7000);
  assert.equal(coordinationRemainingMs(state, 2000), 1000);
  state = transitionUndoCoordination(state, "target-absent", 2100);
  assert.equal(coordinationRemainingMs(state, 2100), 4900);
  state = transitionUndoCoordination(state, "undo-visible", 6900);
  state = transitionUndoCoordination(state, "undo-tapped", 6910);
  state = transitionUndoCoordination(state, "target-restored", 7000);
  assert.equal(state.phase, COORDINATION_PHASES.PASSED);
  assert.throws(
    () => transitionUndoCoordination(state, "target-restored", 7001),
    /already passed/,
  );
});

test("late or out-of-order transient Undo observations fail closed", () => {
  let state = createUndoCoordination({ now: 0, undoWindowMs: 5000 });
  state = transitionUndoCoordination(state, "maestro-complete", 0);
  state = transitionUndoCoordination(state, "target-captured", 1);
  state = transitionUndoCoordination(state, "delete-requested", 2);
  state = transitionUndoCoordination(state, "target-absent", 3);
  state = transitionUndoCoordination(state, "undo-visible", 5003);
  assert.equal(state.phase, COORDINATION_PHASES.FAILED);
  assert.match(state.failure, /deadline/);

  let lateTap = createUndoCoordination({ now: 0, undoWindowMs: 5000 });
  lateTap = transitionUndoCoordination(lateTap, "maestro-complete", 0);
  lateTap = transitionUndoCoordination(lateTap, "target-captured", 1);
  lateTap = transitionUndoCoordination(lateTap, "delete-requested", 2);
  lateTap = transitionUndoCoordination(lateTap, "target-absent", 3);
  lateTap = transitionUndoCoordination(lateTap, "undo-visible", 4999);
  lateTap = transitionUndoCoordination(lateTap, "undo-tapped", 5003);
  assert.equal(lateTap.phase, COORDINATION_PHASES.FAILED);
  assert.match(lateTap.failure, /tapped after/);
});

test("exact restoration retries transient hierarchy failures", async (t) => {
  let now = 0;
  t.mock.method(Date, "now", () => now);
  const identity = {
    timestamp: 123,
    note: "QA exact",
    mood: 6,
    selectors: entrySelectors({ timestamp: 123, note: "QA exact", mood: 6 }),
  };
  let attempts = 0;
  await waitForExactEntry("emulator-5554", identity, {
    timeoutMs: 100,
    pollIntervalMs: 0,
    readHierarchyImpl: () => {
      now += 1;
      attempts += 1;
      if (attempts === 1) throw new Error("transient malformed dump");
      return parseUiHierarchy(exactEntryHierarchy());
    },
  });
  assert.equal(attempts, 2);
});

test("Delete and Undo evidence comes from one hierarchy snapshot with the exact row gone", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  const identity = {
    timestamp: 123,
    note: "QA exact",
    mood: 6,
    selectors: entrySelectors({ timestamp: 123, note: "QA exact", mood: 6 }),
  };
  const undo = `<node text="Undo" resource-id="app:id/undo-delete" content-desc="Undo delete"
    visible-to-user="true" enabled="true" bounds="[10,20][110,80]" />`;
  const snapshots = [
    parseUiHierarchy("<hierarchy></hierarchy>"),
    parseUiHierarchy(exactEntryHierarchy({ visible: false, hiddenDuplicate: true }).replace("</hierarchy>", `${undo}</hierarchy>`)),
    parseUiHierarchy(`<hierarchy>${undo}</hierarchy>`),
  ];
  const budgets = [];

  const observation = waitForDeletedEntryWithUndo("emulator-5554", identity, {
    timeoutMs: 100,
    pollIntervalMs: 0,
    readHierarchyImpl: (_serial, { timeoutMs }) => {
      budgets.push(timeoutMs);
      return snapshots[budgets.length - 1];
    },
  });

  t.mock.timers.tick(40);
  await Promise.resolve();
  t.mock.timers.tick(40);
  const undoNode = await observation;
  assert.deepEqual(budgets, [100, 60, 20]);
  assert.equal(undoNode.text, "Undo");
});

test("restored toast observation starts concurrently and uses the full restoration deadline", async () => {
  const events = [];
  let finishExactEntry;
  const exactEntry = new Promise((resolve) => {
    finishExactEntry = resolve;
  });

  const observation = waitForRestorationEvidence("emulator-5554", { timestamp: 123 }, {
    observeRestoredToast: true,
    timeoutMs: 5000,
    waitForExactEntryImpl: () => {
      events.push("exact-started");
      return exactEntry.then(() => events.push("exact-finished"));
    },
    waitForNodeImpl: async (_serial, matcher, options) => {
      events.push("toast-observed");
      assert.deepEqual(matcher, { testId: "restored-mood-toast" });
        assert.equal(options.timeoutMs, 5000);
      return { text: "Mood restored" };
    },
  });

  await Promise.resolve();
  assert.deepEqual(events, ["exact-started", "toast-observed"]);
  finishExactEntry();
  assert.deepEqual(await observation, { restoredToast: { text: "Mood restored" } });
  assert.deepEqual(events, ["exact-started", "toast-observed", "exact-finished"]);
});

test("exact restoration bounds every hierarchy dump by its cap and remaining deadline", async () => {
  const identity = {
    timestamp: 123,
    note: "QA exact",
    mood: 6,
    selectors: entrySelectors({ timestamp: 123, note: "QA exact", mood: 6 }),
  };
  const originalNow = Date.now;
  const observedTimeouts = [];
  let now = 100;

  Date.now = () => now;
  try {
    await waitForExactEntry("emulator-5554", identity, {
      timeoutMs: 25,
      dumpTimeoutMs: 20,
      pollIntervalMs: 0,
      readHierarchyImpl: (_serial, options) => {
        observedTimeouts.push(options.timeoutMs);
        if (observedTimeouts.length === 1) {
          now = 120;
          throw new Error("transient hierarchy dump failure");
        }
        return parseUiHierarchy(exactEntryHierarchy());
      },
    });
  } finally {
    Date.now = originalNow;
  }

  assert.deepEqual(observedTimeouts, [20, 5]);
});

test("entry identity capture retries with its own bounded hierarchy budget", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  let attempts = 0;
  const observedOptions = [];
  const capture = waitForEntryIdentity("emulator-5554", {
    note: "QA exact",
    mood: 6,
  }, {
    timeoutMs: 3000,
    pollIntervalMs: 0,
    dumpTimeoutMs: 2500,
    readHierarchyImpl: (_serial, options) => {
      attempts += 1;
      observedOptions.push(options);
      if (attempts === 1) throw new Error("transient hierarchy dump failure");
      return parseUiHierarchy(exactEntryHierarchy());
    },
  });

  t.mock.timers.tick(500);
  const identity = await capture;
  assert.equal(attempts, 2);
  assert.equal(identity.timestamp, 123);
  assert.deepEqual(observedOptions.map(({ timeoutMs }) => timeoutMs), [2500, 2500]);
});

test("extracts comparable frame and memory counters from Android diagnostics", () => {
  assert.deepEqual(parseGfxInfo(diagnosticGfx), {
    totalFrames: 120,
    jankyFrames: 9,
    missedVsync: 2,
    highInputLatency: 1,
    slowUIThread: 3,
    slowBitmapUploads: 4,
    slowDraw: 5,
    jankyPercent: 7.5,
  });
  assert.deepEqual(parseMemInfo(diagnosticMemory), {
    totalPssKb: 123456,
    dalvikHeapKb: 12288,
    nativeHeapKb: 34560,
    javaHeapKb: 46848,
  });
});

test("fixture generation covers 1k/10k boundaries with relative positive and negative matches", () => {
  const now = Date.UTC(2031, 4, 1, 12);
  for (const count of [1000, 10000]) {
    const entries = createQaFixture(count, { now });
    assert.equal(entries.length, count);
    assert.equal(entries.every((entry) => entry.timestamp < now), true);
    assert.equal(combinedFilterExpectation(entries, { now }).count, 60);
    assert.equal(entries[0].note.startsWith("QA match"), true);
    assert.equal(entries[5].note.startsWith("QA other"), true);
    assert.equal(entries[0].timestamp - entries[1].timestamp, 2 * 60 * 60 * 1000);
    const [moodMiss, emotionMiss, contextMiss, noteMiss] = entries.slice(1, 5);
    assert.equal(moodMiss.mood, 5);
    assert.equal(moodMiss.emotions[0].name, "Tired");
    assert.equal(emotionMiss.mood, 6);
    assert.equal(emotionMiss.emotions[0].name, "Calm");
    assert.deepEqual(contextMiss.contextTags, ["Work"]);
    assert.match(noteMiss.note, /^QA other /);
    const dateMiss = entries[count > 1081 ? 1081 : count - 1];
    assert.ok(dateMiss.timestamp < now - 90 * 24 * 60 * 60 * 1000);
    assert.equal(dateMiss.mood, 6);
    assert.match(dateMiss.note, /^QA match /);
    assert.equal(dateMiss.emotions[0].name, "Tired");
    assert.deepEqual(dateMiss.contextTags, ["Home"]);
  }
  assert.deepEqual(pageBoundaryIds(1000), [51, 501, 951]);
  assert.deepEqual(pageBoundaryIds(10000), [51, 5001, 9951]);
});

test("filter expectations derive positive membership after the exact 1k/10k edit cycles", () => {
  const now = Date.UTC(2031, 4, 1, 12);
  for (const count of [1000, 10000]) {
    const entries = createQaFixture(count, { now });
    const boundaries = pageBoundaryIds(count);
    const pristine = combinedFilterExpectation(entries, { now });
    const edited = applyNativeStressEditMutations(entries, boundaries);
    const expectation = combinedFilterExpectation(edited, { now });
    const expectedIndexes = pristine.matchingEntryIndexes;

    assert.deepEqual(expectation.matchingEntryIndexes, expectedIndexes);
    assert.equal(expectation.count, 60);
    assert.equal(expectation.matchingEntryIndexes.includes(1), true);
    assert.equal(expectation.matchingEntryIndexes.includes(51), true);
    assert.match(edited[50].note, /Edited for QA cycle 51/);
    assert.equal(edited[5].note.startsWith("QA other"), true);

    const directory = mkdtempSync(join(tmpdir(), "moodinator-filter-materialize-test-"));
    try {
      const materialized = materializeFilter(directory, entries, count, now);
      assert.equal(materialized.expectation.count, expectation.count);
      assert.equal(materialized.refreshedExpectation.count, expectation.count - 1);
      assert.equal(materialized.refreshMutation.entryIndex, 1);
      assert.match(readFileSync(materialized.flowPath, "utf8"), new RegExp(`${materialized.refreshedExpectation.count} total`));
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }
});

test("10k deep identities use a bounded exact-note indexed lookup", () => {
  const directory = mkdtempSync(join(tmpdir(), "moodinator-indexed-cycle-test-"));
  try {
    const entries = createQaFixture(10000, { now: Date.UTC(2031, 4, 1) });
    const entryIndex = 9951;
    const identity = fixtureIdentity(entries, entryIndex, {
      editedNote: `${entries[entryIndex - 1].note} Edited for QA cycle ${entryIndex}.`,
    });
    const flowPath = materializeCycle(directory, identity, 1, { indexedLookup: true });
    const flow = readFileSync(flowPath, "utf8");
    assert.match(flow, /Filter history/);
    assert.match(flow, /Clear filters/);
    assert.match(flow, new RegExp(String(identity.timestamp)));
    assert.match(flow, /QA other 9951: fabricated native stress record\./);
    assert.equal(flow.includes("${TARGET_SETUP}"), false);
    assert.equal(flow.includes("${EDITED_NOTE}"), false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("all deep stress targets use bounded indexed lookup", () => {
  const source = readFileSync(new URL("../scripts/run-native-stress.js", import.meta.url), "utf8");
  assert.match(source, /indexedLookup: entryId > 51/);
});

test("stress comparison allows different revisions with per-build provenance", () => {
  const make = (sourceSha) => ({
    sourceSha,
    installedSourceSha: sourceSha,
    datasetSize: 1000,
    runCount: 2,
    status: "passed",
    acceptance: "accepted",
    workloadHash: "d".repeat(64),
    measurementProtocol,
    measurementProtocolHash: measurementProtocolHash(),
    device: {
      serial: "emulator-5554", api: "35", model: "Pixel", refreshRate: "60",
      avdName: "Pixel_8_API_35", systemFingerprint: "google/sdk_gphone64/x:35/build:userdebug/test-keys",
      cpuAbiList: "x86_64,arm64-v8a", cpuCount: 4, memTotalKb: 4096000,
      displaySize: "Physical size: 1080x2400", displayDensity: "Physical density: 420",
      displayState: "mActiveModeId=1\nDisplayMode{id=1, width=1080, height=2400, fps=60.0}",
    },
    runs: [
      { status: "passed", acceptance: "accepted", thermal: { before: { ok: true, snapshot: "nominal" }, after: { ok: true, snapshot: "nominal" } } },
      { status: "passed", acceptance: "accepted", thermal: { before: { ok: true, snapshot: "nominal" }, after: { ok: true, snapshot: "nominal" } } },
    ],
  });
  const result = validateStressComparison(make("a".repeat(40)), make("b".repeat(40)));
  assert.notEqual(result.baselineSourceSha, result.currentSourceSha);
  assert.throws(() => validateStressComparison(make("a".repeat(40)), {
    ...make("b".repeat(40)), installedSourceSha: "c".repeat(40),
  }), /installed QA binary/);
  assert.throws(() => validateStressComparison(make("a".repeat(40)), {
    ...make("b".repeat(40)), device: { ...make("b".repeat(40)).device, refreshRate: "120" },
  }), /refreshRate/);
  assert.throws(() => validateStressComparison(make("a".repeat(40)), {
    ...make("b".repeat(40)), workloadHash: "e".repeat(64),
  }), /workloadHash/);
  assert.throws(() => validateStressComparison(make("a".repeat(40)), {
    ...make("b".repeat(40)), workloadHash: undefined,
  }), /normalized workload hash/);
  assert.throws(() => validateStressComparison(make("a".repeat(40)), {
    ...make("b".repeat(40)),
    measurementProtocol: { ...measurementProtocol, version: 2 },
    measurementProtocolHash: measurementProtocolHash({ ...measurementProtocol, version: 2 }),
  }), /measurementProtocolHash/);
  assert.throws(() => validateStressComparison(make("a".repeat(40)), {
    ...make("b".repeat(40)), measurementProtocolHash: "e".repeat(64),
  }), /valid measurement protocol hash/);
  assert.throws(() => validateStressComparison(make("a".repeat(40)), {
    ...make("b".repeat(40)), device: { ...make("b".repeat(40)).device, memTotalKb: 8192000 },
  }), /memTotalKb/);
  assert.throws(() => validateStressComparison(make("a".repeat(40)), {
    ...make("b".repeat(40)), device: { ...make("b".repeat(40)).device, displayState: "mActiveModeId=2\nDisplayMode{id=2, fps=120.0}" },
  }), /displayState/);
  assert.throws(() => validateStressComparison(make("a".repeat(40)), {
    ...make("b".repeat(40)), device: { ...make("b".repeat(40)).device, systemFingerprint: undefined },
  }), /device systemFingerprint/);
  const changedThermal = make("b".repeat(40));
  changedThermal.runs[1].thermal.after.snapshot = "throttled";
  assert.throws(() => validateStressComparison(make("a".repeat(40)), changedThermal), /run 2/);
  const failedSummary = make("b".repeat(40));
  failedSummary.status = "failed";
  failedSummary.acceptance = "not-accepted";
  assert.throws(() => validateStressComparison(make("a".repeat(40)), failedSummary), /summary is not accepted/);
  const blockedRun = make("b".repeat(40));
  blockedRun.runs[1] = { ...blockedRun.runs[1], status: "blocked", acceptance: "not-accepted" };
  assert.throws(() => validateStressComparison(make("a".repeat(40)), blockedRun), /2 accepted runs/);
  const missingRun = make("b".repeat(40));
  missingRun.runs.pop();
  assert.throws(() => validateStressComparison(make("a".repeat(40)), missingRun), /2 accepted runs/);
});

test("stress workload hash ignores the fixture wall-clock anchor but detects payload drift", () => {
  const firstNow = Date.UTC(2031, 4, 1, 12, 7, 11, 123);
  const secondNow = Date.UTC(2032, 4, 1, 12, 53, 49, 987);
  const indexes = pageBoundaryIds(1000);
  const first = createQaFixture(1000, { now: firstNow });
  const second = createQaFixture(1000, { now: secondNow });
  assert.equal(normalizedWorkloadHash(first, firstNow, indexes), normalizedWorkloadHash(second, secondNow, indexes));
  second[10].note = "changed payload";
  assert.notEqual(normalizedWorkloadHash(first, firstNow, indexes), normalizedWorkloadHash(second, secondNow, indexes));
});

test("stress workload hash covers mutated payloads and materialized executed routes", () => {
  const now = Date.UTC(2031, 4, 1, 12, 37);
  const entries = createQaFixture(1000, { now });
  const indexes = pageBoundaryIds(1000);
  const routes = {
    importFlow: "import route\n",
    measuredStartFlow: "start route\n",
    cycleTemplate:
      "${ENTRY_ID}|${ENTRY_TIMESTAMP}|${ORIGINAL_NOTE}|${EDITED_NOTE}|${TARGET_SETUP}",
    filterTemplate:
      "${FILTER_NOTE}|${FILTER_COUNT}|${REFRESH_FILTER_COUNT}|${TOTAL_COUNT}|${FIRST_MATCH_TIMESTAMP}|${FIRST_MATCH_NOTE}|${SECOND_MATCH_TIMESTAMP}|${SECOND_MATCH_NOTE}|${FIRST_NON_MATCH_TIMESTAMP}|${FIRST_NON_MATCH_NOTE}|${REFRESH_EDIT_NOTE}",
  };
  const manifest = normalizedWorkloadManifest(entries, now, indexes, routes);
  const editedNote = nativeStressEditNote(
    indexes[0],
    entries[indexes[0] - 1].note,
  );
  assert.equal(manifest.mutatedFixture[indexes[0] - 1].note, editedNote);
  assert.equal(manifest.editMutations[0].note, editedNote);
  assert.match(
    manifest.executedRoutes.cycles[0],
    new RegExp(editedNote.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
  );
  assert.match(manifest.executedRoutes.filters, /QA refresh edit/);

  const originalHash = normalizedWorkloadHash(entries, now, indexes, routes);
  assert.notEqual(
    originalHash,
    normalizedWorkloadHash(entries, now, indexes, {
      ...routes,
      cycleTemplate: `${routes.cycleTemplate}|changed route`,
    }),
  );
  assert.notEqual(
    originalHash,
    normalizedWorkloadHash(entries, now, indexes, {
      ...routes,
      importFlow: "changed import route\n",
    }),
  );
});

test("performance device profile records stable system, compute, memory, and display identity", () => {
  const profile = parseDeviceProfile({
    avdName: "Pixel_8_API_35\n", systemFingerprint: "google/build/fingerprint\n",
    cpuAbiList: "x86_64,arm64-v8a\n", cpuCount: "4\n",
    meminfo: "MemTotal:        4096000 kB\nMemFree: 1 kB\n",
    displaySize: "Physical size: 1080x2400\n", displayDensity: "Physical density: 420\n",
    displayState: "mActiveModeId=1\nDisplayMode{id=1, fps=60.0}\n",
  });
  assert.deepEqual(profile, {
    avdName: "Pixel_8_API_35", systemFingerprint: "google/build/fingerprint",
    cpuAbiList: "x86_64,arm64-v8a", cpuCount: 4, memTotalKb: 4096000,
    displaySize: "Physical size: 1080x2400", displayDensity: "Physical density: 420",
    displayState: "mActiveModeId=1\nDisplayMode{id=1, fps=60.0}",
  });
  assert.throws(() => parseDeviceProfile({
    avdName: "x", systemFingerprint: "x", cpuAbiList: "x", cpuCount: "", meminfo: "",
    displaySize: "x", displayDensity: "x", displayState: "x",
  }), /CPU count and total RAM/);
});

test("device profile captures the full remote display dump and normalizes it locally", () => {
  const calls = [];
  const values = new Map([
    ["getprop ro.kernel.qemu.avd_name", "Pixel_8_API_35\n"],
    ["getprop ro.build.fingerprint", "google/build/fingerprint\n"],
    ["getprop ro.product.cpu.abilist", "x86_64\n"],
    ["nproc", "4\n"],
    ["cat /proc/meminfo", "MemTotal: 4096000 kB\n"],
    ["wm size", "Physical size: 1080x2400\n"],
    ["wm density", "Physical density: 420\n"],
    ["dumpsys display", "ignored\n  mActiveModeId=1\n DisplayMode{id=1, fps=60.0}\n"],
  ]);
  const profile = captureDeviceProfile("emulator-5554", (_serial, args) => {
    calls.push(args);
    return values.get(args.slice(1).join(" ")) ?? "";
  });
  assert.ok(calls.some((args) => args.join(" ") === "shell dumpsys display"));
  assert.ok(calls.every((args) => !args.includes("|") && !args.includes("grep")));
  assert.equal(profile.displayState, "mActiveModeId=1\nDisplayMode{id=1, fps=60.0}");
  assert.equal(normalizeDisplayState("noise\r\n refreshRate=120.0\r\n"), "refreshRate=120.0");
});

test("Android 16 AVD identity uses the boot property and retains the older property fallback", () => {
  const values = new Map([
    ["getprop ro.boot.qemu.avd_name", "Pixel_6_API_36\n"],
    ["getprop ro.kernel.qemu.avd_name", "Pixel_8_API_35\n"],
    ["getprop ro.build.fingerprint", "google/build/fingerprint\n"],
    ["getprop ro.product.cpu.abilist", "arm64-v8a\n"],
    ["nproc", "2\n"], ["cat /proc/meminfo", "MemTotal: 2048000 kB\n"],
    ["wm size", "Physical size: 1080x2400\n"],
    ["wm density", "Physical density: 420\n"],
    ["dumpsys display", "mActiveModeId=1\nDisplayMode{id=1, fps=60.0}\n"],
  ]);
  const adb = (_serial, args) => values.get(args.slice(1).join(" ")) ?? "";
  assert.equal(captureDeviceProfile("emulator-5554", adb).avdName, "Pixel_6_API_36");
  values.delete("getprop ro.boot.qemu.avd_name");
  assert.equal(captureDeviceProfile("emulator-5554", adb).avdName, "Pixel_8_API_35");
  values.delete("getprop ro.kernel.qemu.avd_name");
  assert.throws(() => captureDeviceProfile("emulator-5554", adb), /avdName/);
});

test("measured stress flows do not relaunch the app process", () => {
  for (const flowPath of [
    "../.maestro/flows/native-stress-cycle.yaml",
    "../.maestro/flows/native-stress-filters.yaml",
  ]) {
    const flow = readFileSync(new URL(flowPath, import.meta.url), "utf8");
    assert.equal(flow.includes("launchApp"), false);
  }
  const start = readFileSync(new URL("../.maestro/flows/native-stress-start.yaml", import.meta.url), "utf8");
  assert.match(start, /launchApp:/);
  assert.match(start, /stopApp: false/);
});

test("fixture identities preserve exact original and edited values", () => {
  const entries = createQaFixture(100, { now: Date.UTC(2031, 4, 1) });
  assert.deepEqual(fixtureIdentity(entries, 51, { editedNote: "QA stress edit 51" }), {
    entryIndex: 51,
    timestamp: entries[50].timestamp,
    mood: 6,
    note: "QA stress edit 51",
    originalNote: entries[50].note,
    utcOffsetMinutes: entries[50].utcOffsetMinutes,
    emotions: entries[50].emotions,
    contextTags: entries[50].contextTags,
    energy: entries[50].energy,
    moodScale: entries[50].moodScale,
  });
});

test("stress filter flow applies cleared drafts before asserting the full list", () => {
  const flow = readFileSync(new URL("../.maestro/flows/native-stress-filters.yaml", import.meta.url), "utf8");
  const clearPositions = [...flow.matchAll(/- tapOn: "Clear filters"/g)].map((match) => match.index);
  assert.equal(clearPositions.length, 3);
  const appliedClear = clearPositions[1];
  const emptyStateClear = clearPositions[2];
  const firstShowResults = flow.indexOf('- tapOn: "Show results"', appliedClear);
  assert.ok(firstShowResults > appliedClear && firstShowResults < emptyStateClear);
  const finalAssertion = flow.indexOf("- assertVisible:", emptyStateClear);
  assert.ok(finalAssertion > emptyStateClear);
  assert.equal(flow.indexOf('- tapOn: "Show results"', emptyStateClear), -1);
  const postSave = flow.slice(flow.indexOf('- tapOn: "Save entry"'));
  assert.equal(postSave.includes('${FILTER_COUNT} total'), false);
});

test("stress observes the restored toast concurrently before waiting for removal", () => {
  const source = readFileSync(new URL("../scripts/run-native-stress.js", import.meta.url), "utf8");
  const appeared = source.indexOf("observeRestoredToast: true");
  const removed = source.indexOf('waitForNodeHierarchyGone(options.serial, { testId: "restored-mood-toast" }');
  const memory = source.indexOf("const memory = captureText", appeared);
  assert.ok(appeared >= 0 && removed > appeared && memory > removed);
});

test("visual matrix retains each screen before the next navigation", () => {
  const source = readFileSync(new URL("../scripts/run-native-matrix.js", import.meta.url), "utf8");
  const insightsSource = readFileSync(
    new URL("../src/features/insights/screens/InsightsScreen.tsx", import.meta.url),
    "utf8",
  );
  for (const screen of ["today", "history", "calendar", "charts", "settings"]) {
    assert.match(source, new RegExp(`capture\\(\"${screen}\"\\)`));
  }
  assert.doesNotMatch(source, /capture\("findings"\)/);
  const flow = readFileSync(new URL("../.maestro/flows/native-visual-matrix.yaml", import.meta.url), "utf8");
  assert.equal(flow.includes("Insights tab"), false);
  const openToday = source.indexOf("Today tab, log your mood");
  const todayCapture = source.indexOf('capture("today")', openToday);
  const openHistory = source.indexOf("History tab, view past days and months", todayCapture);
  const landscapeReady = source.indexOf('testId: "week-landscape-ready"', openToday);
  const historyReady = source.indexOf('testId: "history-count"', openHistory);
  const historyCapture = source.indexOf('capture("history")', historyReady);
  assert.ok(openToday >= 0 && landscapeReady > openToday && todayCapture > landscapeReady && openHistory > todayCapture);
  assert.ok(historyReady > openHistory && historyCapture > historyReady);
  const monthView = source.indexOf('contentDescription: "Month view"', openHistory);
  const openInsights = source.indexOf("Insights tab, view mood patterns and summaries", monthView);
  assert.ok(openHistory >= 0 && monthView > openHistory && openInsights > monthView);
  const selectAll = source.indexOf('contentDescription: "All history"', openInsights);
  const loadedSummary = source.indexOf('testId: "insights-loaded-summary"', selectAll);
  assert.ok(selectAll > openInsights && loadedSummary > selectAll);
  const trend = source.indexOf('text: "Trend"', loadedSummary);
  const chartsCapture = source.indexOf('capture("charts")', trend);
  const openSettings = source.indexOf('testId: "open-settings"', chartsCapture);
  assert.ok(trend > loadedSummary && chartsCapture > trend && openSettings > chartsCapture);
  assert.doesNotMatch(source, /contentDescription: "Findings view"/);
  assert.match(source, /testId: "insights-loaded-summary"/);
  assert.match(source, /text: `\$\{fixtureCount\} entries`/);
  assert.match(insightsSource, /testID=\{ready \? "insights-loaded-summary" : undefined\}/);
  // Rendered hook tests verify readiness after range changes and stale replies.
  assert.match(source, /Calendar legend: a dot marks a day with multiple entries/);
  assert.match(source, /Local privacy/);
  assert.match(insightsSource, /<ChartCard title="Comparisons">/);
});

test("one-entry Insights smoke checks comparisons without Findings", () => {
  const flow = readFileSync(new URL("../.maestro/flows/insights.yaml", import.meta.url), "utf8");
  assert.match(flow, /assertVisible: "Trend"/);
  assert.match(flow, /A comparison needs 5 entries with a tag or emotion and 5 without it/);
  assert.doesNotMatch(flow, /Findings view|Calendar view|Charts view|Not enough data yet/);
});

test("visual matrix replaces app data with its complete retained fabricated fixture", () => {
  const fixture = createMatrixFixture(100, { now: Date.UTC(2026, 8, 21, 12) });
  assert.equal(fixture.entries.length, 100);
  assert.equal(JSON.parse(fixture.serialized).length, 100);
  assert.equal(fixture.fixtureNote, fixture.entries[0].note);
  assert.match(fixture.sha256, /^[a-f0-9]{64}$/);

  const source = readFileSync(new URL("../scripts/run-native-matrix.js", import.meta.url), "utf8");
  const generated = source.indexOf("const fixture = createMatrixFixture(options.fixtureCount)");
  const retained = source.indexOf("writeFileSync(fixturePath, fixture.serialized", generated);
  const pushed = source.indexOf('runAdb(options.serial, ["push", fixturePath', retained);
  const replaced = source.indexOf("await importFabricatedFixture(options.serial", pushed);
  const verified = source.indexOf("await verifyFabricatedFixture(options.serial", replaced);
  assert.ok(generated >= 0 && retained > generated && pushed > retained && replaced > pushed && verified > replaced);
  assert.doesNotMatch(source, /fixtureNote: options\.fixtureNote/);
});

test("matrix theme cleanup restores runtime and its independent secure backing value", () => {
  const calls = [];
  restoreTheme(
    "emulator-5554",
    {
      runtimeNightMode: "no",
      nightMode: "null",
    },
    {
      setAndReadTheme: (_serial, value) => calls.push(["runtime", value]),
      restoreSetting: (_serial, namespace, key, value) =>
        calls.push(["setting", namespace, key, value]),
      readRuntimeTheme: () => "no",
    },
  );
  assert.deepEqual(calls, [
    ["runtime", "no"],
    ["setting", "secure", "ui_night_mode", "null"],
  ]);
});

test("matrix theme cleanup rejects backing restoration that changes runtime behavior", () => {
  assert.throws(
    () =>
      restoreTheme(
        "emulator-5554",
        {
          runtimeNightMode: "yes",
          nightMode: "1",
        },
        {
          setAndReadTheme() {},
          restoreSetting() {},
          readRuntimeTheme: () => "no",
        },
      ),
    /runtime night mode was no after backing-value restoration, expected yes/,
  );
});

test("native evidence runners reject nonempty output before overwriting artifacts", () => {
  const directory = mkdtempSync(join(tmpdir(), "moodinator-existing-evidence-"));
  const marker = join(directory, "metadata.json");
  const original = "existing evidence\n";
  try {
    writeFileSync(marker, original);
    assert.throws(() => prepareStressEvidenceDirectory(directory), /must be empty/);
    assert.equal(readFileSync(marker, "utf8"), original);
    assert.throws(() => prepareMatrixEvidenceDirectory(directory), /must be empty/);
    assert.equal(readFileSync(marker, "utf8"), original);
    assert.throws(() => prepareTimezoneEvidenceDirectory(directory), /must be empty/);
    assert.equal(readFileSync(marker, "utf8"), original);
    assert.throws(
      () => prepareSmokeEvidenceDirectory(directory),
      /must be empty/,
    );
    assert.equal(readFileSync(marker, "utf8"), original);

    const newDirectory = join(directory, "new-output");
    prepareStressEvidenceDirectory(newDirectory);
    assert.equal(statSync(newDirectory).isDirectory(), true);
    const emptyDirectory = join(directory, "empty-output");
    mkdirSync(emptyDirectory);
    prepareMatrixEvidenceDirectory(emptyDirectory);
    const timezoneDirectory = join(directory, "timezone-output");
    prepareTimezoneEvidenceDirectory(timezoneDirectory);
    assert.equal(statSync(timezoneDirectory).isDirectory(), true);
    const smokeDirectory = join(directory, "smoke-output");
    prepareSmokeEvidenceDirectory(smokeDirectory);
    assert.equal(statSync(smokeDirectory).isDirectory(), true);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("stress imports use size-aware completion deadlines", () => {
  assert.equal(importCompletionTimeoutMs(1000), 120000);
  assert.equal(importCompletionTimeoutMs(10000), 600000);
  assert.throws(() => importCompletionTimeoutMs(100), /Unsupported stress fixture size/);
});

test("Undo runner captures the row before opening its actions modal", () => {
  const smoke = readFileSync(new URL("../.maestro/smoke.yaml", import.meta.url), "utf8");
  const cycle = readFileSync(new URL("../.maestro/flows/native-stress-cycle.yaml", import.meta.url), "utf8");
  assert.equal(smoke.includes('assertVisible: "Delete entry"'), false);
  assert.equal(cycle.includes('assertVisible: "Delete entry"'), false);
  const source = readFileSync(new URL("../scripts/native-qa-runner.js", import.meta.url), "utf8");
  const capture = source.indexOf("const identity = await waitForEntryIdentity");
  const openActions = source.indexOf("const actionsNode = await waitForNode", capture);
  const deleteAction = source.indexOf("const deleteNode = await waitForNode", openActions);
  assert.ok(capture >= 0 && openActions > capture && deleteAction > openActions);
  assert.match(source.slice(capture, openActions), /dumpTimeoutMs: waitOptions\.identityDumpTimeoutMs/);
  assert.doesNotMatch(source.slice(capture, openActions), /undoDumpTimeoutMs/);
});

test("stress settles imported History before performance reset", () => {
  assert.equal(typeof settleImportedHistory, "function");
  const source = readFileSync(new URL("../scripts/run-native-stress.js", import.meta.url), "utf8");
  const imported = source.indexOf("await importFixture(options.serial, fixtureName, options.size)");
  const launched = source.indexOf("await runMaestro(options.serial, measuredStartFlow", imported);
  const settled = source.indexOf("await settleImportedHistory(options.serial, options.size)", launched);
  const reset = source.indexOf("const gfxReset = captureText", settled);
  const baseline = source.indexOf("const beforeMemory = captureText", settled);
  assert.ok(imported >= 0 && launched > imported && settled > launched && reset > settled && baseline > settled);
  assert.match(source, /testId: "history-count"/);
  assert.match(source, /text: `\$\{expectedCount\} total`/);
  const settleStart = source.indexOf("async function settleImportedHistory");
  const count = source.indexOf('testId: "history-count"', settleStart);
  assert.ok(settleStart >= 0 && count > settleStart);
});

test("delete timing starts before the synchronous ADB tap", () => {
  const source = readFileSync(new URL("../scripts/native-qa-runner.js", import.meta.url), "utf8");
  const transition = source.indexOf('transition(coordination, "delete-requested")');
  const tap = source.indexOf("tapNode(serial, deleteNode", transition);
  assert.ok(transition >= 0 && tap > transition);
});

test("Delete waits for its modal tap callback before inspecting a fresh Undo snapshot", () => {
  const source = readFileSync(new URL("../scripts/native-qa-runner.js", import.meta.url), "utf8");
  const tap = source.indexOf("const deleteTap = tapNode(serial, deleteNode");
  const coherentSnapshot = source.indexOf("await waitForDeletedEntryWithUndo(serial, identity", tap);
  const undoTap = source.indexOf("tapNode(serial, undoNode", coherentSnapshot);
  assert.ok(tap >= 0 && coherentSnapshot > tap && undoTap > coherentSnapshot);
});

test("functional evidence failures outrank unavailable diagnostics", () => {
  assert.equal(evidenceStatus({
    routeError: new Error("Maestro assertion failed"),
    requiredFailures: [{ status: "blocked" }],
  }), "failed");
  assert.equal(evidenceStatus({
    routeError: new Error("adb not installed"),
    requiredFailures: [{ status: "failed" }],
  }), "failed");
  assert.equal(evidenceStatus({
    routeError: new Error("adb not installed"),
    requiredFailures: [{ status: "blocked" }],
  }), "blocked");
});

test("canonical ADB connectivity failures block native evidence", () => {
  const unavailable = [
    "error: device offline",
    "error: device unauthorized. Please check the confirmation dialog on your device.",
    "error: no devices/emulators found",
    "spawnSync adb ETIMEDOUT",
    "adb -s emulator-5554 shell pm path timed out after 15000ms",
  ];
  for (const message of unavailable) {
    assert.equal(isToolUnavailable(new Error(message)), true, message);
    assert.equal(evidenceStatus({ routeError: new Error(message) }), "blocked", message);
  }

  const stderrError = new Error("Command failed: adb -s emulator-5554 shell pm path app");
  stderrError.stderr = Buffer.from("error: device offline\n");
  assert.equal(isToolUnavailable(stderrError), true);
  assert.equal(evidenceStatus({ routeError: stderrError }), "blocked");
});

// Keep the test runner's own reporting streams out of the captured diagnostics.
function startFakeMaestro(t) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.kill = t.mock.fn();
  const tee = { stdout: "", stderr: "" };
  const result = runMaestro("emulator-5554", "flow.yaml", {
    timeoutMs: 1000,
    spawnImpl: () => child,
    stdoutStream: { write: (chunk) => { tee.stdout += String(chunk); } },
    stderrStream: { write: (chunk) => { tee.stderr += String(chunk); } },
  });
  return { child, result, tee };
}

test("Maestro failures tee and retain stdout and stderr for availability classification", async (t) => {
  const { child, result, tee } = startFakeMaestro(t);
  child.stdout.emit("data", Buffer.from("Maestro output\n"));
  child.stderr.emit("data", Buffer.from("error: device unauthorized\n"));
  child.emit("exit", 1, null);
  child.emit("close", 1, null);
  await assert.rejects(result, (error) => {
    assert.equal(error.stdout.toString(), "Maestro output\n");
    assert.equal(error.stderr.toString(), "error: device unauthorized\n");
    assert.equal(isToolUnavailable(error), true);
    return true;
  });
  assert.equal(tee.stdout, "Maestro output\n");
  assert.equal(tee.stderr, "error: device unauthorized\n");
});

test("Maestro retains output emitted after exit and settles only after stdio close", async (t) => {
  const { child, result } = startFakeMaestro(t);
  let settled = false;
  const completion = result.finally(() => { settled = true; });

  child.stdout.emit("data", Buffer.from("before exit\n"));
  child.emit("exit", 1, null);
  await Promise.resolve();
  assert.equal(settled, false);
  child.stderr.emit("data", Buffer.from("late diagnostic\n"));
  child.emit("close", 1, null);

  await assert.rejects(completion, (error) => {
    assert.equal(error.stdout.toString(), "before exit\n");
    assert.equal(error.stderr.toString(), "late diagnostic\n");
    return true;
  });
});

test("Maestro enforces its timeout until stdio closes", async (t) => {
  const { child, result } = startFakeMaestro(t);
  child.emit("exit", 0, null);
  t.mock.timers.tick(999);
  assert.equal(child.kill.mock.callCount(), 0);
  t.mock.timers.tick(1);
  assert.deepEqual(child.kill.mock.calls.map(({ arguments: args }) => args), [["SIGTERM"]]);
  child.emit("close", 0, null);
  await assert.rejects(result, /exceeded its 1000ms timeout/);
  t.mock.timers.tick(2000);
  assert.equal(child.kill.mock.callCount(), 1);
});

test("matrix and timezone Maestro launches use the diagnostic-retaining wrapper", () => {
  for (const relativePath of [
    "../scripts/run-native-matrix.js",
    "../scripts/run-native-timezone.js",
  ]) {
    const source = readFileSync(new URL(relativePath, import.meta.url), "utf8");
    assert.match(
      source,
      /runMaestro: runMaestroWithDiagnostics.*require\("\.\/native-qa-runner"\)/,
    );
    assert.match(source, /return runMaestroWithDiagnostics\(serial,/);
    assert.match(source, /await runMaestro\(/);
  }
});

test("Android shell reports missing atrace as unavailable tooling only for its exact diagnostic", () => {
  const unavailable = new Error("adb shell atrace exited 127");
  unavailable.stderr = Buffer.from("/system/bin/sh: atrace: inaccessible or not found\n");
  assert.equal(isToolUnavailable(unavailable), true);
  assert.equal(evidenceStatus({ routeError: unavailable }), "blocked");

  assert.equal(isToolUnavailable(new Error("atrace: permission denied")), false);
  assert.equal(isToolUnavailable(new Error("report says atrace: inaccessible or not found during assertion")), false);
});

test("ADB command and app assertion failures remain failed evidence", () => {
  const failures = [
    "adb shell atrace exited 1: atrace denied",
    "adb shell dumpsys returned malformed output",
    "Expected node not found in the UI hierarchy",
    "Timed out waiting for the source SHA node",
    "Maestro assertion failed",
  ];
  for (const message of failures) {
    assert.equal(isToolUnavailable(new Error(message)), false, message);
    assert.equal(evidenceStatus({ routeError: new Error(message) }), "failed", message);
  }
});

const QA_LAUNCHER = "com.lab4code.moodinator.qa/com.lab4code.moodinator.MainActivity";

function fakeLaunchAdb(args, { resolved = `priority=0 preferredOrder=0 match=0x108000\n${QA_LAUNCHER}\n`, started = "Status: ok\nLaunchState: COLD\nComplete\n" } = {}) {
  if (args.includes("resolve-activity")) return resolved;
  if (args.includes("start")) return started;
  return "";
}

test("installed QA build must expose the requested source SHA", async () => {
  assert.equal(stressInstalledBuildGuard, assertInstalledQaBuild);
  const sourceSha = "b".repeat(40);
  const calls = [];
  const result = await assertInstalledQaBuild("emulator-5554", sourceSha, {
    execFile: (_command, args) => {
      calls.push(args);
      return args.includes("path") ? "package:/data/app/base.apk\n" : fakeLaunchAdb(args);
    },
    waitForNodeImpl: async (_serial, matcher) => {
      assert.deepEqual(matcher, { testId: `qa-source-sha-${sourceSha}` });
    },
  });
  assert.deepEqual(result, { appId: "com.lab4code.moodinator.qa", sourceSha });
  assert.deepEqual(calls[1], ["-s", "emulator-5554", "shell", "dumpsys", "package", "com.lab4code.moodinator.qa"]);
  assert.deepEqual(calls.at(-1), ["-s", "emulator-5554", "shell", "am", "start", "-W", "-n", QA_LAUNCHER]);
  assert.equal(calls.some((args) => args.includes("monkey")), false);
});

test("QA launch fails clearly when Android cannot resolve or start the launcher", () => {
  const launch = (responses) => launchQaApp("emulator-5554", {
    execFile: (_command, args) => fakeLaunchAdb(args, responses),
  });
  assert.equal(launch({}), QA_LAUNCHER);
  assert.throws(() => launch({ resolved: "No activity found\n" }), /Could not resolve the launcher activity.*No activity found/);
  assert.throws(
    () => launch({ started: "Starting: Intent { cmp=x }\nError: Activity class does not exist.\n" }),
    /Could not launch [\s\S]*Activity class does not exist/,
  );
  assert.throws(() => launch({ started: "Status: timeout\n" }), /Could not launch .*Status: timeout/);
});

test("installed QA build rejects debuggable packages before collecting evidence", async () => {
  const sourceSha = "b".repeat(40);
  const calls = [];
  let sourceProbeCalled = false;
  await assert.rejects(
    assertInstalledQaBuild("emulator-5554", sourceSha, {
      execFile: (_command, args) => {
        calls.push(args);
        if (args.includes("path")) return "package:/data/app/base.apk\n";
        if (args.includes("dumpsys")) return "  flags=[ DEBUGGABLE HAS_CODE ALLOW_CLEAR_USER_DATA ]\n";
        return "";
      },
      waitForNodeImpl: async () => { sourceProbeCalled = true; },
    }),
    /debuggable.*non-debuggable release build/,
  );
  assert.equal(calls.length, 2);
  assert.equal(sourceProbeCalled, false);
  assert.equal(packageIsDebuggable("  pkgFlags=[ HAS_CODE ]\n"), false);
  assert.equal(packageIsDebuggable("  privateFlags=[ PROFILEABLE_BY_SHELL ]\n"), false);
});

test("late restoration and cleanup failures fail closed", () => {
  assert.throws(
    () => assertCoordinationPassed({ phase: COORDINATION_PHASES.FAILED, failure: "restored too late" }),
    /restored too late/,
  );
  const journeyError = new Error("journey failed");
  const restorationError = new Error("restore failed");
  const combined = combineOperationalErrors(journeyError, restorationError);
  assert.match(combined.message, /journey failed/);
  assert.match(combined.message, /Restoration also failed: restore failed/);
  assert.deepEqual(combined.errors, [journeyError, restorationError]);
});

test("required ADB captures and trace finalization cannot produce accepted evidence on failure", () => {
  const directory = mkdtempSync(join(tmpdir(), "moodinator-qa-test-"));
  try {
    const failedMemory = captureText(
      "emulator-5554",
      ["shell", "dumpsys", "meminfo", "app"],
      join(directory, "memory.txt"),
      { required: true, runAdbImpl: () => { throw new Error("adb exited 1: offline"); } },
    );
    assert.equal(failedMemory.ok, false);
    assert.equal(failedMemory.required, true);
    const failedStart = startTrace("emulator-5554", {
      runAdbImpl: () => { throw new Error("adb exited 1: atrace denied"); },
    });
    assert.equal(failedStart.status, "failed");

    const failedStop = stopTrace(
      "emulator-5554",
      join(directory, "trace.txt"),
      { status: "started" },
      { capture: () => ({ ok: false, output: "", error: "adb exited 1: stop failed" }) },
    );
    assert.equal(failedStop.status, "failed");

    const summary = summarizeRunEvidence({
      run: 1,
      beforeMemory: failedMemory,
      boundaryMemory: [],
      afterMemory: failedMemory,
      gfxReset: failedMemory,
      gfx: failedMemory,
      trace: failedStop,
    });
    assert.equal(summary.status, "failed");
    assert.equal(summary.acceptance, "not-accepted");
    assert.ok(summary.requiredEvidenceFailures.length >= 4);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("zero-frame gfx captures fail required stress evidence", () => {
  const successfulCapture = { ok: true, output: diagnosticMemory };
  const summary = summarizeRunEvidence({
    run: 1,
    beforeMemory: successfulCapture,
    boundaryMemory: [],
    afterMemory: successfulCapture,
    gfxReset: { ok: true, output: "reset" },
    gfx: { ok: true, output: "Total frames rendered: 0\nJanky frames: 0 (0.00%)\n" },
    trace: { ok: true, status: "captured" },
  });
  assert.equal(summary.status, "failed");
  assert.match(summary.requiredEvidenceFailures[0].error, /greater than zero/);
});

test("trace evidence is captured only after a successful non-empty stop", () => {
  const directory = mkdtempSync(join(tmpdir(), "moodinator-trace-test-"));
  try {
    const empty = stopTrace(
      "emulator-5554",
      join(directory, "empty.trace"),
      { status: "started" },
      { capture: () => ({ ok: true, output: "   " }) },
    );
    assert.equal(empty.status, "failed");
    assert.equal(empty.ok, false);
    const boilerplate = stopTrace(
      "emulator-5554",
      join(directory, "zero.trace"),
      { status: "started" },
      { capture: () => ({ ok: true, output: "# tracer: nop\n# entries-in-buffer/entries-written: 0/0   #P:8\n" }) },
    );
    assert.equal(boilerplate.status, "failed");
    assert.equal(boilerplate.ok, false);
    const overwritten = stopTrace(
      "emulator-5554",
      join(directory, "overwritten.trace"),
      { status: "started" },
      { capture: () => ({ ok: true, output: "# entries-in-buffer/entries-written: 0/2   #P:8\n" }) },
    );
    assert.equal(overwritten.status, "failed");
    assert.equal(overwritten.ok, false);
    const captured = stopTrace(
      "emulator-5554",
      join(directory, "captured.trace"),
      { status: "started" },
      { capture: () => ({ ok: true, output: "# entries-in-buffer/entries-written: 2/2   #P:8\n" }) },
    );
    assert.equal(captured.status, "captured");
    assert.equal(captured.ok, true);
    let traceOptions = null;
    stopTrace("emulator-5554", join(directory, "large.trace"), { status: "started" }, {
      capture: (_serial, _args, _path, options) => {
        traceOptions = options;
        return { ok: true, output: "# entries-in-buffer/entries-written: 1/1   #P:8\n" };
      },
    });
    assert.equal(traceOptions.maxBuffer, 32 * 1024 * 1024);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("normal-motion matrix values are explicit and nonzero", () => {
  assert.equal(animationValueForState(false), "1");
  assert.equal(animationValueForState(true), "0");
  assert.equal(themeValueForState("no"), "1");
  assert.equal(themeValueForState("yes"), "2");
  assert.equal(themeValueForState("auto"), "0");
  assert.equal(isAbsentSettingValue("null"), true);
  assert.equal(isAbsentSettingValue(""), true);
  assert.equal(isAbsentSettingValue("1"), false);
});

test("evidence startup requires the executing sealed prepared workspace", () => {
  const directory = mkdtempSync(join(tmpdir(), "moodinator-evidence-provenance-test-"));
  const preparedSha = "a".repeat(40);
  try {
    writeFileSync(join(directory, "tracked.js"), "original\n");
    writePreparedSourceMetadata(directory, preparedSha, ["tracked.js"]);
    assert.throws(() => requirePreparedSourceSha(directory, {}), /Android source is not sealed/);
    mkdirSync(join(directory, "android"), { recursive: true });
    writeFileSync(join(directory, "android", "settings.gradle"), "// generated\n");
    sealPreparedNativeSource(directory);
    assert.equal(requirePreparedSourceSha(directory, {}), preparedSha);
    writeFileSync(join(directory, "tracked.js"), "mutated\n");
    assert.throws(() => requirePreparedSourceSha(directory, {}), /tracked\.js differs from source/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("every native evidence runner binds provenance before parsing invocation", () => {
  for (const runner of ["smoke", "stress", "matrix", "timezone"]) {
    const source = readFileSync(join(process.cwd(), "scripts", `run-native-${runner}.js`), "utf8");
    const startup = source.match(/async function main\([^]*?\n}/)?.[0] ?? "";
    const provenance = startup.indexOf("requirePreparedSourceSha(root)");
    const options = startup.indexOf("parseOptions(argv)");
    assert.ok(provenance >= 0, `${runner} must validate prepared provenance`);
    assert.ok(options >= 0 && provenance < options, `${runner} must validate provenance before invocation`);
  }
});

test("prepared QA provenance is authoritative and rejects stale environment SHAs", () => {
  const directory = mkdtempSync(join(tmpdir(), "moodinator-provenance-test-"));
  const preparedSha = "c".repeat(40);
  try {
    writeFileSync(join(directory, "tracked.js"), "original\n");
    const filePath = writePreparedSourceMetadata(directory, preparedSha, ["tracked.js"]);
    assert.equal(filePath, join(directory, QA_SOURCE_METADATA));
    assert.equal(statSync(filePath).mode & 0o777, 0o444);
    assert.throws(() => readPreparedSourceSha(directory, {}), /Android source is not sealed/);
    assert.equal(readPreparedSourceSha(directory, { MOODINATOR_QA_PREPARE_NATIVE: "1" }), preparedSha);
    mkdirSync(join(directory, "android", "app", "src", "main"), { recursive: true });
    writeFileSync(join(directory, "android", "app", "src", "main", "AndroidManifest.xml"), "<manifest />\n");
    sealPreparedNativeSource(directory);
    assert.throws(
      () => readPreparedSourceSha(directory, { MOODINATOR_QA_PREPARE_NATIVE: "1" }),
      /may only be used before Android source is sealed/,
    );
    assert.equal(readPreparedSourceSha(directory, { MOODINATOR_SOURCE_SHA: preparedSha }), preparedSha);
    assert.throws(
      () => readPreparedSourceSha(directory, { MOODINATOR_SOURCE_SHA: "d".repeat(40) }),
      /does not match prepared source/,
    );
    assert.throws(
      () => readPreparedSourceSha(directory, { MOODINATOR_SOURCE_SHA: "mistyped" }),
      /does not match prepared source/,
    );
    writeFileSync(join(directory, "tracked.js"), "edited after prepare\n");
    assert.throws(
      () => readPreparedSourceSha(directory, { MOODINATOR_SOURCE_SHA: preparedSha }),
      /tracked\.js differs from source/,
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("prepared QA provenance rejects unmanifested Metro and changed native inputs", () => {
  const directory = mkdtempSync(join(tmpdir(), "moodinator-provenance-input-test-"));
  const preparedSha = "e".repeat(40);
  try {
    mkdirSync(join(directory, "src", "services"), { recursive: true });
    writeFileSync(join(directory, "src", "services", "bootstrapService.ts"), "export default 1;\n");
    writePreparedSourceMetadata(directory, preparedSha, ["src/services/bootstrapService.ts"]);
    writeFileSync(join(directory, "src", "services", "bootstrapService.android.ts"), "export default 2;\n");
    assert.throws(
      () => readPreparedSourceSha(directory, { MOODINATOR_QA_PREPARE_NATIVE: "1" }),
      /unexpected input src\/services\/bootstrapService\.android\.ts/,
    );
    rmSync(join(directory, "src", "services", "bootstrapService.android.ts"));
    mkdirSync(join(directory, "node_modules", "dependency"), { recursive: true });
    writeFileSync(join(directory, "node_modules", "dependency", "index.js"), "generated dependency\n");
    writeFileSync(join(directory, "expo-env.d.ts"), "/// generated Expo types\n");
    mkdirSync(join(directory, "android", "app", "src", "main", "java"), { recursive: true });
    const nativeFile = join(directory, "android", "app", "src", "main", "java", "MainApplication.kt");
    writeFileSync(nativeFile, "// generated\n");
    sealPreparedNativeSource(directory);
    mkdirSync(join(directory, "android", "app", "build", "generated"), { recursive: true });
    writeFileSync(join(directory, "android", "app", "build", "generated", "output"), "build output\n");
    mkdirSync(join(directory, "android", "app", ".cxx", "Release", "arm64-v8a"), { recursive: true });
    writeFileSync(join(directory, "android", "app", ".cxx", "Release", "arm64-v8a", "build.ninja"), "build output\n");
    assert.equal(readPreparedSourceSha(directory, {}), preparedSha);
    writeFileSync(nativeFile, "// edited after sealing\n");
    assert.throws(() => readPreparedSourceSha(directory, {}), /MainApplication\.kt differs from source/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("prepared iOS provenance seals native inputs while excluding Pods and build outputs", () => {
  const directory = mkdtempSync(join(tmpdir(), "moodinator-ios-provenance-test-"));
  const sourceSha = "a".repeat(40);
  const prebuild = { MOODINATOR_QA_PREPARE_NATIVE: "1" };
  try {
    writeFileSync(join(directory, "tracked.js"), "source\n");
    writePreparedSourceMetadata(directory, sourceSha, ["tracked.js"]);
    assert.throws(() => readPreparedSourceSha(directory, {}, "ios"), /iOS source is not sealed/);
    assert.equal(readPreparedSourceSha(directory, prebuild, "ios"), sourceSha);
    mkdirSync(join(directory, "ios", "Moodinator.xcodeproj"), { recursive: true });
    writeFileSync(join(directory, "ios", "Moodinator.xcodeproj", "project.pbxproj"), "native project\n");
    writeFileSync(join(directory, "ios", "Podfile"), "native dependency configuration\n");
    writeFileSync(join(directory, "ios", "Podfile.lock"), "locked dependencies\n");
    mkdirSync(join(directory, "ios", "Pods"), { recursive: true });
    writeFileSync(join(directory, "ios", "Pods", "dependency"), "installed dependency\n");
    sealPreparedNativeSource(directory, "ios");
    const metadata = JSON.parse(readFileSync(join(directory, QA_SOURCE_METADATA), "utf8"));
    assert.equal(metadata.nativePlatform, "ios");
    assert.ok(Object.hasOwn(metadata.files, "ios/Podfile.lock"));
    assert.equal(Object.hasOwn(metadata.files, "ios/Pods/dependency"), false);
    mkdirSync(join(directory, "ios", "build"), { recursive: true });
    writeFileSync(join(directory, "ios", "build", "output"), "build output\n");
    writeFileSync(join(directory, "ios", "Pods", "dependency"), "updated dependency output\n");
    assert.equal(readPreparedSourceSha(directory, {}, "ios"), sourceSha);
    assert.throws(() => readPreparedSourceSha(directory, prebuild, "ios"), /may only be used before iOS source is sealed/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("prepared iOS provenance rejects source and native tampering and missing inputs", () => {
  const directory = mkdtempSync(join(tmpdir(), "moodinator-ios-tampering-test-"));
  try {
    writeFileSync(join(directory, "tracked.js"), "source\n");
    writePreparedSourceMetadata(directory, "b".repeat(40), ["tracked.js"]);
    mkdirSync(join(directory, "ios", "Moodinator"), { recursive: true });
    const nativeFile = join(directory, "ios", "Moodinator", "AppDelegate.swift");
    writeFileSync(nativeFile, "native source\n");
    writeFileSync(join(directory, "tracked.js"), "changed before seal\n");
    assert.throws(() => sealPreparedNativeSource(directory, "ios"), /tracked\.js differs from source/);
    assert.equal(JSON.parse(readFileSync(join(directory, QA_SOURCE_METADATA), "utf8")).nativeSealed, false);
    writeFileSync(join(directory, "tracked.js"), "source\n");
    sealPreparedNativeSource(directory, "ios");
    for (const [file, original, expected] of [
      [nativeFile, "native source\n", /AppDelegate\.swift differs from source/],
      [join(directory, "tracked.js"), "source\n", /tracked\.js differs from source/],
    ]) {
      writeFileSync(file, "tampered\n");
      assert.throws(() => readPreparedSourceSha(directory, {}, "ios"), expected);
      writeFileSync(file, original);
    }
    const additional = join(directory, "ios", "Moodinator", "Extra.swift");
    writeFileSync(additional, "unsealed native source\n");
    assert.throws(() => readPreparedSourceSha(directory, {}, "ios"), /unexpected input ios\/Moodinator\/Extra\.swift/);
    rmSync(additional);
    rmSync(nativeFile);
    assert.throws(() => readPreparedSourceSha(directory, {}, "ios"), /AppDelegate\.swift is missing/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("prepared provenance rejects mismatched native platforms and preserves legacy Android seals", () => {
  for (const platform of ["android", "ios"]) {
    const directory = mkdtempSync(join(tmpdir(), "moodinator-platform-seal-test-"));
    try {
      writeFileSync(join(directory, "tracked.js"), "source\n");
      writePreparedSourceMetadata(directory, "c".repeat(40), ["tracked.js"]);
      mkdirSync(join(directory, platform));
      writeFileSync(join(directory, platform, "native-source"), "native\n");
      sealPreparedNativeSource(directory, platform);
      const other = platform === "ios" ? "android" : "ios";
      assert.throws(() => readPreparedSourceSha(directory, {}, other), /sealed for .* requested/);
      if (platform === "android") {
        const filePath = join(directory, QA_SOURCE_METADATA);
        const metadata = JSON.parse(readFileSync(filePath, "utf8"));
        delete metadata.nativePlatform;
        chmodSync(filePath, 0o644);
        writeFileSync(filePath, JSON.stringify(metadata));
        chmodSync(filePath, 0o444);
        assert.equal(readPreparedSourceSha(directory, {}), metadata.sourceSha);
        assert.throws(() => readPreparedSourceSha(directory, {}, "ios"), /sealed for android, requested ios/);
      } else {
        const filePath = join(directory, QA_SOURCE_METADATA);
        const metadata = JSON.parse(readFileSync(filePath, "utf8"));
        metadata.nativePlatform = "android";
        chmodSync(filePath, 0o644);
        writeFileSync(filePath, JSON.stringify(metadata));
        chmodSync(filePath, 0o444);
        assert.throws(() => readPreparedSourceSha(directory, {}, "android"), /invalid native platform inputs/);
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }
});

test("iOS seal requires its own generated source and rejects unrelated native inputs", () => {
  const directory = mkdtempSync(join(tmpdir(), "moodinator-ios-missing-source-test-"));
  try {
    writeFileSync(join(directory, "tracked.js"), "source\n");
    writePreparedSourceMetadata(directory, "d".repeat(40), ["tracked.js"]);
    mkdirSync(join(directory, "ios", "Pods"), { recursive: true });
    writeFileSync(join(directory, "ios", "Pods", "dependency"), "dependency\n");
    assert.throws(() => sealPreparedNativeSource(directory, "ios"), /No generated iOS source found/);
    mkdirSync(join(directory, "android"));
    writeFileSync(join(directory, "android", "settings.gradle"), "other platform\n");
    assert.throws(() => sealPreparedNativeSource(directory, "ios"), /unexpected input android\/settings\.gradle/);
    assert.throws(() => sealPreparedNativeSource(directory, "web"), /Unsupported native QA platform/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("native seal CLI accepts iOS and keeps Android as its default", () => {
  for (const platform of ["android", "ios"]) {
    const directory = mkdtempSync(join(tmpdir(), "moodinator-seal-cli-test-"));
    try {
      mkdirSync(join(directory, "scripts"));
      const files = ["scripts/seal-native-qa.js", "scripts/qa-source-provenance.js"];
      for (const file of files) writeFileSync(join(directory, file), readFileSync(join(process.cwd(), file)));
      writePreparedSourceMetadata(directory, "e".repeat(40), files);
      mkdirSync(join(directory, platform));
      writeFileSync(join(directory, platform, "native-source"), "native\n");
      const args = platform === "ios" ? ["--platform=ios"] : [];
      const output = execFileSync(process.execPath, [join(directory, files[0]), ...args], { encoding: "utf8" });
      assert.match(output, platform === "ios" ? /Prepared iOS source sealed/ : /Prepared Android source sealed/);
      assert.equal(readPreparedSourceSha(directory, {}, platform), "e".repeat(40));
      assert.throws(
        () => execFileSync(process.execPath, [join(directory, files[0]), "--platform=web"], { stdio: "pipe" }),
        /Usage: qa:seal-native/,
      );
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }
});

test("QA preparation copies committed HEAD blobs despite assume-unchanged worktree edits", () => {
  const directory = mkdtempSync(
    join(tmpdir(), "moodinator-prepare-source-test-"),
  );
  const outputs = mkdtempSync(
    join(tmpdir(), "moodinator-prepare-output-test-"),
  );
  try {
    execFileSync("git", ["init", "-q"], { cwd: directory });
    execFileSync("git", ["config", "user.email", "qa@example.invalid"], {
      cwd: directory,
    });
    execFileSync("git", ["config", "user.name", "QA Test"], { cwd: directory });
    writeFileSync(join(directory, "tracked.txt"), "committed bytes\n");
    execFileSync("git", ["add", "tracked.txt"], { cwd: directory });
    execFileSync("git", ["commit", "-q", "-m", "fixture"], { cwd: directory });
    execFileSync("git", ["update-index", "--assume-unchanged", "tracked.txt"], {
      cwd: directory,
    });
    writeFileSync(join(directory, "tracked.txt"), "hidden worktree edit\n");
    assert.equal(
      execFileSync("git", ["status", "--porcelain"], {
        cwd: directory,
        encoding: "utf8",
      }),
      "",
    );

    const { destination } = prepareNativeQa(directory, outputs);
    assert.equal(
      readFileSync(join(destination, "tracked.txt"), "utf8"),
      "committed bytes\n",
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
    rmSync(outputs, { recursive: true, force: true });
  }
});

test("QA preparation enumerates the captured SHA when HEAD advances and deletes a file", () => {
  const directory = mkdtempSync(
    join(tmpdir(), "moodinator-prepare-race-test-"),
  );
  const outputs = mkdtempSync(
    join(tmpdir(), "moodinator-prepare-race-output-test-"),
  );
  try {
    execFileSync("git", ["init", "-q"], { cwd: directory });
    execFileSync("git", ["config", "user.email", "qa@example.invalid"], {
      cwd: directory,
    });
    execFileSync("git", ["config", "user.name", "QA Test"], { cwd: directory });
    writeFileSync(join(directory, "kept.txt"), "captured revision\n");
    execFileSync("git", ["add", "kept.txt"], { cwd: directory });
    execFileSync("git", ["commit", "-q", "-m", "captured"], { cwd: directory });

    const { destination, sourceSha } = prepareNativeQa(directory, outputs, {
      afterSourceCapture() {
        execFileSync("git", ["rm", "-q", "kept.txt"], { cwd: directory });
        execFileSync("git", ["commit", "-q", "-m", "advance and delete"], {
          cwd: directory,
        });
      },
    });
    assert.equal(
      readFileSync(join(destination, "kept.txt"), "utf8"),
      "captured revision\n",
    );
    assert.notEqual(
      execFileSync("git", ["rev-parse", "HEAD"], {
        cwd: directory,
        encoding: "utf8",
      }).trim(),
      sourceSha,
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
    rmSync(outputs, { recursive: true, force: true });
  }
});

test("QA config derives its embedded SHA from prepared provenance", () => {
  const configSource = readFileSync(new URL("../app.config.js", import.meta.url), "utf8");
  const metroSource = readFileSync(new URL("../metro.config.js", import.meta.url), "utf8");
  const prepareSource = readFileSync(new URL("../scripts/prepare-native-qa.js", import.meta.url), "utf8");
  assert.match(configSource, /readPreparedSourceSha\(__dirname, process\.env, isIosConfig \? "ios" : "android"\)/);
  assert.match(metroSource, /MOODINATOR_VARIANT === "qa"/);
  assert.match(metroSource, /readPreparedSourceSha\(\s*__dirname, process\.env, isIosQaConfig \? "ios" : "android"/);
  assert.match(metroSource, /MOODINATOR_METRO_MAX_WORKERS/);
  assert.match(prepareSource, /writePreparedSourceMetadata\(destination, sourceSha, copiedTracked\)/);
  assert.doesNotMatch(configSource, /const sourceSha = process\.env\.MOODINATOR_SOURCE_SHA/);
});

test("QA iOS config does not require Android-sealed provenance", () => {
  const previousVariant = process.env.MOODINATOR_VARIANT;
  const previousPlatform = process.env.EAS_BUILD_PLATFORM;
  const previousProof = process.env.MOODINATOR_QA_ENCRYPTION_PROOF;
  process.env.MOODINATOR_VARIANT = "qa";
  process.env.EAS_BUILD_PLATFORM = "ios";
  delete process.env.MOODINATOR_QA_ENCRYPTION_PROOF;
  try {
    const configure = require("../app.config.js");
    const configured = configure({
      config: {
        name: "Moodinator",
        ios: { bundleIdentifier: "com.lab4code.moodinator" },
        android: { package: "com.lab4code.moodinator" },
        extra: { retained: true },
      },
    });
    assert.equal(configured.ios.bundleIdentifier, "com.lab4code.moodinator.qa");
    assert.equal(configured.android.package, "com.lab4code.moodinator.qa");
    assert.deepEqual(configured.extra, { retained: true });
    assert.doesNotThrow(() => {
      const metroPath = require.resolve("../metro.config.js");
      delete require.cache[metroPath];
      require(metroPath);
      delete require.cache[metroPath];
    });
  } finally {
    if (previousVariant === undefined) delete process.env.MOODINATOR_VARIANT;
    else process.env.MOODINATOR_VARIANT = previousVariant;
    if (previousPlatform === undefined) delete process.env.EAS_BUILD_PLATFORM;
    else process.env.EAS_BUILD_PLATFORM = previousPlatform;
    if (previousProof === undefined) delete process.env.MOODINATOR_QA_ENCRYPTION_PROOF;
    else process.env.MOODINATOR_QA_ENCRYPTION_PROOF = previousProof;
  }
});

function evaluateQaConfig(filename, workspace, env) {
  const module = { exports: {} };
  const source = readFileSync(join(process.cwd(), filename), "utf8");
  runInNewContext(source, {
    __dirname: workspace,
    process: { env },
    module,
    require(specifier) {
      // Test the real config/provenance boundary without running Expo or Metro.
      if (specifier === "expo/metro-config") return { getDefaultConfig: () => ({ resolver: {}, transformer: {} }) };
      if (specifier === "nativewind/metro") return { withNativeWind: (config) => config };
      if (specifier === "./scripts/qa-source-provenance") return require("../scripts/qa-source-provenance.js");
      if (specifier === "./scripts/metro-material-symbols") return require("../scripts/metro-material-symbols.js");
      return require(specifier);
    },
  }, { filename });
  return filename === "app.config.js"
    ? module.exports({ config: { extra: { retained: true } } })
    : module.exports;
}

test("iOS encryption proof config binds source and native seal through either declared platform", () => {
  for (const platformKey of ["EAS_BUILD_PLATFORM", "EXPO_OS"]) {
    const directory = mkdtempSync(join(tmpdir(), "moodinator-ios-proof-config-test-"));
    const sourceSha = "f".repeat(40);
    const env = { MOODINATOR_VARIANT: "qa", MOODINATOR_QA_ENCRYPTION_PROOF: "1", [platformKey]: "ios" };
    try {
      for (const filename of ["app.config.js", "metro.config.js"]) {
        assert.throws(() => evaluateQaConfig(filename, directory, env), /require prepared source metadata/);
      }
      writeFileSync(join(directory, "tracked.js"), "source\n");
      writePreparedSourceMetadata(directory, sourceSha, ["tracked.js"]);
      for (const filename of ["app.config.js", "metro.config.js"]) {
        assert.throws(() => evaluateQaConfig(filename, directory, env), /iOS source is not sealed/);
        assert.doesNotThrow(() => evaluateQaConfig(filename, directory, { ...env, MOODINATOR_QA_PREPARE_NATIVE: "1" }));
      }
      mkdirSync(join(directory, "ios"));
      const nativeFile = join(directory, "ios", "Podfile");
      writeFileSync(nativeFile, "native configuration\n");
      sealPreparedNativeSource(directory, "ios");
      const configured = evaluateQaConfig("app.config.js", directory, env);
      assert.equal(configured.extra.qaSourceSha, sourceSha);
      assert.equal(configured.extra.qaEncryptionProof, true);
      assert.equal(configured.extra.retained, true);
      assert.doesNotThrow(() => evaluateQaConfig("metro.config.js", directory, env));
      for (const filename of ["app.config.js", "metro.config.js"]) {
        assert.throws(
          () => evaluateQaConfig(filename, directory, { ...env, MOODINATOR_QA_PREPARE_NATIVE: "1" }),
          /may only be used before iOS source is sealed/,
        );
      }
      writeFileSync(nativeFile, "changed native configuration\n");
      for (const filename of ["app.config.js", "metro.config.js"]) {
        assert.throws(() => evaluateQaConfig(filename, directory, env), /Podfile differs from source/);
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }
});

test("iOS encryption proof config rejects an Android seal", () => {
  const directory = mkdtempSync(join(tmpdir(), "moodinator-ios-wrong-seal-config-test-"));
  try {
    writeFileSync(join(directory, "tracked.js"), "source\n");
    writePreparedSourceMetadata(directory, "a".repeat(40), ["tracked.js"]);
    mkdirSync(join(directory, "android"));
    writeFileSync(join(directory, "android", "settings.gradle"), "native configuration\n");
    sealPreparedNativeSource(directory);
    const env = { MOODINATOR_VARIANT: "qa", MOODINATOR_QA_ENCRYPTION_PROOF: "1", EXPO_OS: "ios" };
    for (const filename of ["app.config.js", "metro.config.js"]) {
      assert.throws(() => evaluateQaConfig(filename, directory, env), /sealed for android, requested ios/);
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("history metadata markers are mounted only in provenance-bound QA builds", () => {
  const source = readFileSync(
    new URL("../src/components/DisplayMoodItem.tsx", import.meta.url),
    "utf8",
  );
  assert.match(source, /const hasQaMetadata = \/\^\[0-9a-f\]\{40\}\$\/\.test\(/);
  assert.match(source, /\{hasQaMetadata \? \(\s*<>[^]*mood-entry-offset-/);
  const marker = source.slice(source.indexOf("function QaMetadataMarker"), source.indexOf("function MoodTag"));
  assert.match(marker, /accessible\s+accessibilityLabel=\{testID\}/);
  assert.match(marker, /importantForAccessibility="yes"/);
  assert.match(marker, /width: 1, height: 1/);
  assert.match(marker, /pointerEvents="none"/);
});

test("generated QA manifest validation preserves production source and release safety gates", () => {
  const directory = mkdtempSync(join(tmpdir(), "moodinator-manifest-test-"));
  const manifestPath = join(directory, "android/app/build/intermediates/merged_manifests/release/AndroidManifest.xml");
  const write = (relativePath, contents) => {
    const parts = relativePath.split("/");
    mkdirSync(join(directory, ...parts.slice(0, -1)), { recursive: true });
    writeFileSync(join(directory, relativePath), contents);
  };
  for (const file of ["package.json", "app.json", "eas.json", "scripts/check-android-release-config.js", "src/app/settings/developer.tsx"]) {
    write(file, readFileSync(new URL(`../${file}`, import.meta.url)));
  }
  const sourceApp = readFileSync(new URL("../app.json", import.meta.url), "utf8");
  const productionPackage = "com.lab4code.moodinator";
  const qaPackage = `${productionPackage}.qa`;
  const permissions = [
    "android.permission.INTERNET", "android.permission.USE_BIOMETRIC", "android.permission.USE_FINGERPRINT",
    "android.permission.VIBRATE", "android.permission.ACCESS_NETWORK_STATE", "android.permission.RECEIVE_BOOT_COMPLETED",
    "android.permission.POST_NOTIFICATIONS", "android.permission.WAKE_LOCK",
  ];
  const generated = ({ packageName = qaPackage, scheme = "moodinator-qa", receiverPackage = packageName, debuggable = false, extraPermission = "" } = {}) =>
    `<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="${packageName}">
      <uses-sdk android:targetSdkVersion="36" />
      ${[...permissions, `${receiverPackage}.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`, ...(extraPermission ? [extraPermission] : [])]
        .map((permission) => `<uses-permission android:name="${permission}" />`).join("\n")}
      <application android:allowBackup="false" android:debuggable="${debuggable}">
        <activity><intent-filter><data android:scheme="${scheme}" /></intent-filter></activity>
      </application>
    </manifest>`;
  const nativeInputs = (variant) => {
    const qa = variant === "qa";
    write("android/app/src/main/AndroidManifest.xml", `<manifest xmlns:android="http://schemas.android.com/apk/res/android"><application android:allowBackup="false"><activity><intent-filter><data android:scheme="${qa ? "moodinator-qa" : "moodinator"}" /></intent-filter></activity></application></manifest>`);
    write("android/app/src/main/res/values/strings.xml", `<resources><string name="app_name">${qa ? "Moodinator QA" : "Moodinator"}</string></resources>`);
    write("android/app/build/intermediates/merged_manifests/release/AndroidManifest.xml", generated(qa ? {} : { packageName: productionPackage, scheme: "moodinator" }));
  };
  const run = (args = [], variant = "production") => spawnSync(process.execPath, [
    "--max-old-space-size=64", join(directory, "scripts/check-android-release-config.js"), "--require-generated-manifest", ...args,
  ], { encoding: "utf8", env: { ...process.env, MOODINATOR_VARIANT: variant }, timeout: 10000 });
  try {
    nativeInputs("production");
    assert.equal(run().status, 0);
    nativeInputs("qa");
    assert.notEqual(run().status, 0, "production validation must reject QA-generated inputs");
    assert.equal(run(["--variant", "qa"]).status, 0);
    assert.equal(run([], "qa").status, 0);
    assert.notEqual(run(["--variant", "unknown"]).status, 0);

    writeFileSync(manifestPath, generated({ packageName: productionPackage }));
    assert.match(run(["--variant", "qa"]).stderr, /must use package com\.lab4code\.moodinator\.qa/);
    writeFileSync(manifestPath, generated({ scheme: "moodinator" }));
    assert.match(run(["--variant", "qa"]).stderr, /must use the moodinator-qa deep-link scheme/);
    writeFileSync(manifestPath, generated({ receiverPackage: productionPackage }));
    assert.match(run(["--variant", "qa"]).stderr, /permission surface differs/);
    writeFileSync(manifestPath, generated({ debuggable: true }));
    assert.match(run(["--variant", "qa"]).stderr, /must not be debuggable/);
    writeFileSync(manifestPath, generated({ extraPermission: "android.permission.CAMERA" }));
    assert.match(run(["--variant", "qa"]).stderr, /permission surface differs/);

    writeFileSync(manifestPath, generated());
    const invalidSource = JSON.parse(sourceApp);
    invalidSource.expo.android.package = qaPackage;
    write("app.json", JSON.stringify(invalidSource));
    assert.match(run(["--variant", "qa"]).stderr, /Android package must be com\.lab4code\.moodinator/);
    write("app.json", sourceApp);
    rmSync(manifestPath);
    assert.match(run(["--variant", "qa"]).stderr, /No generated release manifest found/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("README enters the prepared workspace before native QA installation", () => {
  const source = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  assert.match(
    source,
    /QA_WORKSPACE="\$\(pnpm run qa:prepare \| tee \/dev\/stderr \| sed -n '[^']+'\)"\ncd "\$QA_WORKSPACE"\npnpm install --frozen-lockfile/,
  );
});

test("native QA builds one ABI for the only attached emulator", () => {
  const adbFor = (attached, name = "Pixel_A") => (args) => {
    if (args[0] === "devices") return `List of devices attached\r\n${attached.map((line) => `${line}\r\n`).join("")}\r\n`;
    assert.equal(args[1], "emulator-5554");
    return args[2] === "emu" ? `${name}\r\nOK\r\n` : "x86_64\r\n";
  };
  const alone = adbFor(["emulator-5554\tdevice"]);
  assert.deepEqual(qaBuildCommand(resolveQaEmulator("emulator-5554", alone)), {
    args: ["exec", "expo", "run:android", "--variant", "release", "--device", "Pixel_A"],
    env: { ORG_GRADLE_PROJECT_reactNativeArchitectures: "x86_64", MOODINATOR_VARIANT: "qa" },
  });
  for (const serial of [undefined, "R5CT10ABCDE"]) {
    assert.throws(() => resolveQaEmulator(serial, alone), /serial of a disposable emulator/);
  }
  assert.throws(() => resolveQaEmulator("emulator-5556", alone), /is not running/);
  assert.throws(() => resolveQaEmulator("emulator-5554", adbFor(["emulator-5554\toffline"])), /is not running/);
  // Expo also considers phones and offline emulators, and any of them can have the same name.
  for (const other of ["emulator-5556\tdevice", "emulator-5556\toffline", "R5CT10ABCDE\tdevice", "R5CT10ABCDE\tunauthorized", "192.168.1.5:5555\tdevice", "odd serial\tdevice", "emulator-5554\tdevice"]) {
    assert.throws(() => resolveQaEmulator("emulator-5554", adbFor([other, "emulator-5554\tdevice"])),
      /Attach only emulator-5554/, other);
  }
  assert.throws(() => resolveQaEmulator("emulator-5554", adbFor(["emulator-5554\tdevice"], "")), /Could not read/);
});

test("timezone evidence requires accepted, distinct device states", () => {
  const rejected = requestRuntimeTimeZone("emulator-5554", "UTC", {
    runAdbImpl: () => { throw new Error("permission denied"); },
    readDeviceTimeZoneImpl: () => ({ settings: "UTC", property: "UTC", value: "UTC" }),
  });
  assert.equal(rejected.requestError, "permission denied");
  assert.equal(Boolean(!rejected.requestError && verifyRequestedTimeZone("UTC", rejected.value)), false);
  assert.deepEqual(selectRuntimeTimeZone("Pacific/Auckland", "UTC"), {
    settings: "Pacific/Auckland",
    property: "UTC",
    value: "UTC",
  });
  assert.deepEqual(selectRuntimeTimeZone("UTC", ""), {
    settings: "UTC",
    property: null,
    value: null,
  });
  assert.equal(verifyRequestedTimeZone("UTC", "UTC"), true);
  assert.equal(verifyRequestedTimeZone("Pacific/Auckland", "UTC"), false);
  const accepted = evaluateTimezoneObservations([
    {
      requestedTimeZone: "UTC",
      actualTimeZone: "UTC",
      accepted: true,
      tested: true,
      contentDescription: "January 1, 2026",
      matchesExpectedRecordedDateTime: true,
    },
    {
      requestedTimeZone: "Pacific/Auckland",
      actualTimeZone: "Pacific/Auckland",
      accepted: true,
      tested: true,
      contentDescription: "January 1, 2026",
      matchesExpectedRecordedDateTime: true,
    },
  ]);
  assert.equal(accepted.status, "passed");
  assert.equal(accepted.stableRecordedLabel, true);

  const missingRecordedDateTime = evaluateTimezoneObservations([
    {
      requestedTimeZone: "UTC",
      actualTimeZone: "UTC",
      accepted: true,
      tested: true,
      contentDescription: "Mood entry: Uncomfortable (6)",
      matchesExpectedRecordedDateTime: false,
    },
    {
      requestedTimeZone: "Pacific/Auckland",
      actualTimeZone: "Pacific/Auckland",
      accepted: true,
      tested: true,
      contentDescription: "Mood entry: Uncomfortable (6)",
      matchesExpectedRecordedDateTime: false,
    },
  ]);
  assert.equal(missingRecordedDateTime.status, "failed");
  assert.equal(missingRecordedDateTime.sameRecordedLabel, true);
  assert.equal(missingRecordedDateTime.expectedRecordedDateTime, false);

  const refused = evaluateTimezoneObservations([
    {
      requestedTimeZone: "UTC",
      actualTimeZone: "UTC",
      accepted: true,
      tested: true,
      contentDescription: "January 1, 2026",
    },
    {
      requestedTimeZone: "Pacific/Auckland",
      actualTimeZone: "UTC",
      accepted: false,
      tested: false,
      contentDescription: null,
    },
  ]);
  assert.equal(refused.status, "blocked");
  assert.equal(refused.stableRecordedLabel, false);

  const failureBeforeRefusal = evaluateTimezoneObservations([
    {
      requestedTimeZone: "UTC",
      actualTimeZone: "UTC",
      accepted: true,
      tested: true,
      contentDescription: "Mood entry: Uncomfortable (6), logged at the wrong time",
      matchesExpectedRecordedDateTime: false,
    },
    {
      requestedTimeZone: "Pacific/Auckland",
      actualTimeZone: "UTC",
      accepted: false,
      tested: false,
    },
  ]);
  assert.equal(failureBeforeRefusal.status, "failed");
  assert.equal(failureBeforeRefusal.stableRecordedLabel, false);
});

test("timezone functional failure outranks later unavailable operational and restoration errors", () => {
  const observations = [{
    requestedTimeZone: "UTC",
    actualTimeZone: "UTC",
    accepted: true,
    tested: true,
    contentDescription: "Mood entry: Uncomfortable (6), logged at the wrong time",
    matchesExpectedRecordedDateTime: false,
  }];
  const operationalError = new Error("adb device offline");
  const restorationError = new Error("adb device offline during timezone restoration");
  const result = evaluateTimezoneResult(observations, operationalError, restorationError);

  assert.equal(result.status, "failed");
  assert.equal(result.evaluation.functionalFailure, true);
  assert.equal(result.evaluation.stableRecordedLabel, false);
  assert.match(result.finalError.message, /adb device offline/);
  assert.match(result.finalError.message, /Restoration also failed: adb device offline during timezone restoration/);
  assert.deepEqual(result.finalError.errors, [operationalError, restorationError]);
});

test("timezone restoration accepts an unsupported command when runtime is already original", () => {
  assert.equal(
    setRuntimeTimeZone("emulator-5554", "UTC", {
      runAdbImpl: () => { throw new Error("cmd: Can't find service: alarm"); },
      readDeviceTimeZoneImpl: () => ({ value: "UTC" }),
    }),
    "UTC",
  );
});

test("timezone restoration fails when an unsupported command leaves runtime unrestored", () => {
  assert.throws(
    () => setRuntimeTimeZone("emulator-5554", "UTC", {
      runAdbImpl: () => { throw new Error("cmd: Can't find service: alarm"); },
      readDeviceTimeZoneImpl: () => ({ value: "Pacific/Auckland" }),
    }),
    /Android runtime timezone was Pacific\/Auckland, expected UTC.*Can't find service: alarm/,
  );
});

test("timezone fixture expectation uses its nonzero half-hour recorded offset", () => {
  const entries = createTimezoneFixture();
  assert.equal(entries.length, 100);
  assert.equal(entries[0].utcOffsetMinutes, -330);
  const entry = {
    timestamp: Date.UTC(2026, 0, 2, 4, 15),
    utcOffsetMinutes: -330,
  };
  const expected = recordedDateTimeExpectation(entry);
  assert.deepEqual(expected, {
    dateLabel: "Fri, Jan 2",
    timeLabel: "9:45 AM",
  });
  assert.equal(
    labelContainsRecordedDateTime(
      "Mood entry: Uncomfortable (6), logged on Fri, Jan 2 at 9:45 AM",
      expected,
    ),
    true,
  );
  assert.equal(
    labelContainsRecordedDateTime(
      "Mood entry: Uncomfortable (6), logged on Fri, Jan 2 at 4:15 AM",
      expected,
    ),
    false,
  );

  assert.deepEqual(recordedDateTimeExpectation(entry, "en-GB", false), {
    dateLabel: "Fri 2 Jan",
    timeLabel: "9:45",
  });
  assert.equal(
    labelContainsRecordedDateTime(
      "Mood entry: Uncomfortable (6), logged on Fri 2 Jan at 9:45",
      recordedDateTimeExpectation(entry, "en-GB", false),
    ),
    true,
  );
});
