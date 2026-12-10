// Runs a Next.js command with the repo-root .env loaded and the right port.
// On Render (and most PaaS) the public port is $PORT; locally it's WEB_PORT (default 3000).
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const envFile = resolve(root, ".env");
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

const [cmd, ...args] = process.argv.slice(2);
if (args[0] === "dev" || args[0] === "start") {
  args.push("-p", process.env.PORT || process.env.WEB_PORT || "3000");
}
const child = spawn(cmd === "next" ? "next" : cmd, args, { stdio: "inherit", shell: process.platform === "win32", env: process.env });
child.on("exit", (code) => process.exit(code ?? 0));
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => child.kill(sig));
