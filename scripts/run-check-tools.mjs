#!/usr/bin/env node

import { spawn } from "node:child_process";
import { chromePath } from "./lib/chrome-path.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const APP = join(ROOT, "app-v2");
/* Vite resolves import.meta.env while it builds the module graph. Set the isolated
   Auth project first; the browser harness handles both identity and workspace
   sync requests without contacting that synthetic service. */
process.env.VITE_CLOUD_AUTH_URL = "https://auth.check-tools.test";
const { createServer } = await import(pathToFileURL(join(APP, "node_modules", "vite", "dist", "node", "index.js")).href);


const server = await createServer({
  root: APP,
  logLevel: "error",
  /* The app now verifies authoritative MFA factor state before mounting the
     workspace. Give this isolated browser a deterministic fake Auth project;
     check-tools intercepts its session and workspace endpoints inside the browser. */
  define: {
    "import.meta.env.VITE_CLOUD_AUTH_URL": JSON.stringify("https://auth.check-tools.test"),
  },
  server: { host: "127.0.0.1", port: 0, strictPort: false },
});

try {
  await server.listen();
  const address = server.httpServer?.address();
  if (!address || typeof address === "string") throw new Error("Unable to determine the local test server port.");
  const chrome = chromePath();
  if (!chrome) throw new Error("Chrome or Chromium is required for the tool workflow check.");

  await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [join(ROOT, "scripts", "check-tools.mjs")], {
      cwd: ROOT,
      stdio: "inherit",
      env: {
        ...process.env,
        GR_BASE: `http://127.0.0.1:${address.port}`,
        GR_CHROME: chrome,
        GR_ISOLATED_BROWSER: "1",
      },
    });
    child.once("error", reject);
    child.once("exit", (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`check-tools exited with ${signal ? `signal ${signal}` : `code ${code}`}.`));
    });
  });
} finally {
  await server.close();
}
