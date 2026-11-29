import "dotenv/config";
import net from "node:net";
import { spawn, spawnSync } from "node:child_process";

const isWin = process.platform === "win32";
const npxBin = isWin ? "npx.cmd" : "npx";

function isPortOpen(port, host = "127.0.0.1") {
  return new Promise((resolve) => {
    const socket = net.connect(port, host, () => {
      socket.destroy();
      resolve(true);
    });
    socket.on("error", () => {
      socket.destroy();
      resolve(false);
    });
  });
}

async function waitForPort(port, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await isPortOpen(port)) return true;
    await new Promise((r) => setTimeout(r, 400));
  }
  return false;
}

async function main() {
  const dbUrl = process.env.DATABASE_URL || "";
  const needsLocalPrismaDev =
    !dbUrl || dbUrl.includes("localhost:51214") || dbUrl.includes("127.0.0.1:51214");

  let dbProcess = null;

  if (needsLocalPrismaDev) {
    const alreadyRunning = await isPortOpen(51214);
    if (!alreadyRunning) {
      console.log("Starting local Prisma PostgreSQL server (port 51214)...");
      dbProcess = spawn(
        npxBin,
        ["prisma", "dev", "-n", "travelmate", "-P", "51214", "-p", "51213", "--shadow-db-port", "51215"],
        {
          stdio: "pipe",
          shell: isWin,
        }
      );

      dbProcess.stderr?.on("data", (chunk) => {
        const text = String(chunk).trim();
        if (text) console.error(`[prisma dev] ${text}`);
      });

      const ready = await waitForPort(51214, 25000);
      if (!ready) {
        console.error(
          "Could not start local Prisma PostgreSQL server on port 51214. Start it manually with: npx prisma dev -n travelmate -P 51214 -p 51213 --shadow-db-port 51215"
        );
      } else {
        console.log("Local PostgreSQL server is ready on localhost:51214.");
        spawnSync(npxBin, ["prisma", "migrate", "deploy"], {
          stdio: "inherit",
          shell: isWin,
        });
      }
    } else {
      console.log("Local PostgreSQL server already running on localhost:51214.");
    }
  }

  console.log("Starting Next.js development server...");
  const nextProcess = spawn(npxBin, ["next", "dev"], {
    stdio: "inherit",
    shell: isWin,
  });

  function cleanup(signal) {
    if (nextProcess && !nextProcess.killed) {
      nextProcess.kill(signal);
    }
    if (dbProcess && !dbProcess.killed) {
      dbProcess.kill(signal);
    }
    process.exit(0);
  }

  process.on("SIGINT", () => cleanup("SIGINT"));
  process.on("SIGTERM", () => cleanup("SIGTERM"));

  nextProcess.on("exit", (code) => {
    if (dbProcess && !dbProcess.killed) {
      dbProcess.kill();
    }
    process.exit(code ?? 0);
  });
}

main().catch((err) => {
  console.error("Failed to start local dev environment:", err);
  process.exit(1);
});
