const { execFileSync, spawnSync } = require("node:child_process");

function runAdb(args) {
  return execFileSync("adb", args, { encoding: "utf8" });
}

function firstLine(output) {
  return output.split("\n", 1)[0].trim();
}

// Expo picks a device by name only, so the name must lead to exactly this emulator.
function resolveQaEmulator(serial, adb = runAdb) {
  if (!/^emulator-\d+$/.test(serial ?? "")) {
    throw new Error("Use the serial of a disposable emulator, for example: pnpm run qa:build emulator-5554");
  }
  const running = [...adb(["devices"]).matchAll(/^(emulator-\d+)\s+device\s*$/gm)].map((match) => match[1]);
  if (!running.includes(serial)) throw new Error(`${serial} is not running; start it first`);
  const name = firstLine(adb(["-s", serial, "emu", "avd", "name"]));
  const abi = firstLine(adb(["-s", serial, "shell", "getprop", "ro.product.cpu.abi"]));
  if (!name || !abi) throw new Error(`Could not read the name and ABI of ${serial}`);
  const twin = running.find((other) => other !== serial && firstLine(adb(["-s", other, "emu", "avd", "name"])) === name);
  if (twin) throw new Error(`${twin} runs the same AVD (${name}); stop it so the app installs on ${serial}`);
  return { abi, name };
}

// A release build compiles native code for all four ABIs unless it is told which one the emulator uses.
function qaBuildCommand({ abi, name }) {
  return {
    args: ["exec", "expo", "run:android", "--variant", "release", "--device", name],
    env: { ORG_GRADLE_PROJECT_reactNativeArchitectures: abi, MOODINATOR_VARIANT: "qa" },
  };
}

if (require.main === module) {
  try {
    const { args, env } = qaBuildCommand(resolveQaEmulator(process.argv[2]));
    const result = spawnSync("pnpm", args, { env: { ...process.env, ...env }, stdio: "inherit" });
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { qaBuildCommand, resolveQaEmulator };
