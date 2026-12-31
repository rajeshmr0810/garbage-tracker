import { spawn } from "node:child_process";

const isWin = process.platform === "win32";
const npmCmd = isWin ? "npm.cmd" : "npm";

function startService(label, cwd, args) {
  const child = isWin
    ? spawn(`${npmCmd} ${args.join(" ")}`, {
        cwd,
        stdio: ["inherit", "pipe", "pipe"],
        shell: true
      })
    : spawn(npmCmd, args, {
        cwd,
        stdio: ["inherit", "pipe", "pipe"]
      });

  const prefix = `[${label}]`;
  child.stdout.on("data", (chunk) => {
    for (const line of String(chunk).split(/\r?\n/)) {
      if (line) process.stdout.write(`${prefix} ${line}\n`);
    }
  });
  child.stderr.on("data", (chunk) => {
    for (const line of String(chunk).split(/\r?\n/)) {
      if (line) process.stderr.write(`${prefix} ${line}\n`);
    }
  });
  child.on("exit", (code) => {
    if (code !== 0 && code !== null) {
      console.error(`${prefix} exited with code ${code}`);
    }
  });
  return child;
}

console.log("Starting CleanWard Live Server (Backend :4000 + Frontend :5173)...");
const backend = startService("backend", "cleanward-backend", ["run", "dev"]);
const frontend = startService("frontend", "cleanward-frontend", ["run", "dev"]);

function shutdown() {
  console.log("\nStopping CleanWard servers...");
  backend.kill("SIGINT");
  frontend.kill("SIGINT");
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
