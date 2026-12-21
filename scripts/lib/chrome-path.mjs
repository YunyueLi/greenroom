import { existsSync } from "node:fs";

/** Resolve the installed browser for local and Linux CI checks. */
export function chromePath() {
  if (process.env.GR_CHROME) return process.env.GR_CHROME;
  const candidates = process.platform === "darwin"
    ? ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"]
    : ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser"];
  return candidates.find(existsSync) ?? "";
}
