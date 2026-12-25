const { execFileSync } = require("node:child_process");
const { mkdirSync, mkdtempSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const path = require("node:path");
const { writePreparedSourceMetadata } = require("./qa-source-provenance");

function prepareNativeQa(root, temporaryRoot = tmpdir(), { afterSourceCapture } = {}) {
  const sourceSha = execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  }).trim();
  if (!/^[0-9a-f]{40}$/.test(sourceSha)) {
    throw new Error(`Originating checkout did not provide a full source SHA: ${sourceSha}`);
  }
  const worktreeStatus = execFileSync("git", ["status", "--porcelain", "--untracked-files=all"], {
    cwd: root,
    encoding: "utf8",
  }).trim();
  if (worktreeStatus) {
    throw new Error("Native QA preparation requires a clean checkout so evidence matches the printed source SHA.");
  }
  afterSourceCapture?.(sourceSha);
  const destination = mkdtempSync(path.join(temporaryRoot, "moodinator-qa-"));
  const tracked = execFileSync("git", ["ls-tree", "-r", "-z", "--name-only", sourceSha], { cwd: root })
    .toString().split("\0");
  const copiedTracked = [];
  for (const file of tracked) {
    if (!file || /^(android|ios|node_modules|\.git|\.agents|credentials)\//.test(file)
      || /(^|\/)\.env|credentials|\.(jks|p12|key|pem)$/.test(file)) continue;
    const target = path.join(destination, file);
    mkdirSync(path.dirname(target), { recursive: true });
    const committedBlob = execFileSync("git", ["cat-file", "blob", `${sourceSha}:${file}`], {
      cwd: root,
      maxBuffer: 100 * 1024 * 1024,
    });
    writeFileSync(target, committedBlob);
    copiedTracked.push(file);
  }
  const sourceMetadata = writePreparedSourceMetadata(destination, sourceSha, copiedTracked);
  return { destination, sourceMetadata, sourceSha };
}

if (require.main === module) {
  const result = prepareNativeQa(path.resolve(__dirname, ".."));
  console.log(`QA workspace: ${result.destination}`);
  console.log(`QA source metadata: ${result.sourceMetadata}`);
  console.log(`Prepared source SHA: ${result.sourceSha}`);
  console.log("In that directory: pnpm install --frozen-lockfile");
  console.log("Then: MOODINATOR_VARIANT=qa MOODINATOR_QA_PREPARE_NATIVE=1 pnpm exec expo prebuild --platform android --clean");
  console.log("Then: pnpm run qa:seal-native");
  console.log("Then: QA_ABI=\"$(adb -s emulator-5554 shell getprop ro.product.cpu.abi | tr -d '\\r')\"");
  console.log("Then: ORG_GRADLE_PROJECT_reactNativeArchitectures=\"${QA_ABI:?start the emulator first}\" MOODINATOR_VARIANT=qa pnpm exec expo run:android --variant release --device");
  console.log("Select a disposable emulator, and use its serial in the QA_ABI line. The QA package has separate local storage.");
}

module.exports = { prepareNativeQa };
