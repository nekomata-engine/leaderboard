/** Runs a game's code where it can reach nothing: see `runInSandbox`. */
import { execFile } from "node:child_process";
import { join } from "node:path";

/** No game gets here: its script ends the check before. */
const FRAMES = 1_000_000;

/** More than any script has to print. */
const MAX_OUTPUT = 1 << 20;

/** Bytes. A script that takes more fails, before the machine runs out. */
const MAX_MEMORY = 2 * 2 ** 30;
const MAX_FILES = 256 * 2 ** 20;

/**
 * Runs a script with `nekomata check`, in a sandbox. The script reaches no network, no other
 * process and no secret. Of this machine's files it can read only the system's programs, the
 * engine, the game and the recording, and it can write only temporary ones.
 *
 * @param {object} run
 * @param {string} run.engine the `nekomata` binary
 * @param {string} run.game the game's folder
 * @param {string} run.script in that folder
 * @param {string} run.recording a file
 * @param {number} run.seconds how long it can take
 * @returns {Promise<{ ended: "well" | "failed" | "too late", out: string }>} with what it printed. A game
 *   can print the recording, so `out` must not be logged
 */
export function runInSandbox({ engine, game, script, recording, seconds }) {
  const args = [
    "--unshare-all", "--die-with-parent", "--new-session", "--clearenv",
    "--ro-bind", "/usr", "/usr", "--symlink", "usr/bin", "/bin", "--symlink", "usr/lib", "/lib", "--symlink", "usr/lib64", "/lib64",
    "--proc", "/proc", "--dev", "/dev", "--size", String(MAX_FILES), "--tmpfs", "/tmp",
    "--ro-bind", engine, "/engine", "--ro-bind", game, "/game", "--ro-bind", recording, "/recording",
    "--setenv", "HOME", "/tmp", "--setenv", "PATH", "/usr/bin", "--setenv", "REPLAY_RECORDING", "/recording",
    "--chdir", "/game",
    "--", "/usr/bin/prlimit", `--as=${MAX_MEMORY}`, "/engine", "check", join("/game", script), "--frames", String(FRAMES),
  ];
  // bwrap's own process is in the sandbox too, and its environment can be read there: so it gets none
  const options = { env: {}, timeout: seconds * 1000, killSignal: "SIGKILL", maxBuffer: MAX_OUTPUT };
  return new Promise((resolve) => {
    execFile("/usr/bin/bwrap", args, options, (error, out) => {
      const isLate = error?.killed && error.code !== "ERR_CHILD_PROCESS_STDIO_MAXBUFFER";
      resolve({ ended: !error ? "well" : isLate ? "too late" : "failed", out });
    });
  });
}
