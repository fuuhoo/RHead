// Start the dev app.
//
// The dev server port defaults to 1420 (the Tauri convention), but
// Hyper-V / WSL / Docker can reserve that range on some machines - the
// server then fails with "listen EACCES: permission denied". Set
// RHEAD_DEV_PORT to move it out of the way:
//
//   RHEAD_DEV_PORT=9600 npm run tauri:dev
//
// Both the vite server and the Tauri devUrl have to agree on the port, so
// they are set from the same value here.

import { spawn } from "node:child_process";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";

const port = Number(process.env.RHEAD_DEV_PORT) || 1420;

// vite reads RHEAD_DEV_PORT itself (see vite.config.ts)
process.env.RHEAD_DEV_PORT = String(port);

// The Tauri CLI wants the devUrl in its config. A file is used instead of a
// JSON string because the Windows shell strips the quotes out of one.
const dir = mkdtempSync(join(tmpdir(), "rhead-dev-"));
const cfgPath = join(dir, "tauri-dev.json");
writeFileSync(
  cfgPath,
  JSON.stringify({ build: { devUrl: `http://localhost:${port}` } }, null, 2)
);

const tauri = spawn("npx", ["tauri", "dev", "--config", cfgPath], {
  stdio: "inherit",
  shell: process.platform === "win32",
  env: { ...process.env, RHEAD_DEV_PORT: String(port) },
});

tauri.on("exit", (code) => process.exit(code ?? 0));
