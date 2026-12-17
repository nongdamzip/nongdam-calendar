// Builds the web version into dist/ for GitHub Pages, with the share pages' Firebase settings.
import { execSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

// Expo reads the .env files for the app itself; this script reads them the same way for the share pages.
for (const f of [".env.production", ".env"]) {
  if (!existsSync(f)) continue;
  for (const line of readFileSync(f, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && m[2] && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}

execSync("npx expo export --platform web --output-dir dist", { stdio: "inherit" });
const cfg = { apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY || "", projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID || "" };
writeFileSync("dist/config.json", JSON.stringify(cfg));
writeFileSync("dist/.nojekyll", "");
console.log("dist/ is ready", cfg.projectId ? "(share pages on)" : "(no Firebase settings: share pages off)");
