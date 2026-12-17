// Builds the web version into dist/ for GitHub Pages, with the share pages' Firebase settings.
import { execSync } from "node:child_process";
import { writeFileSync } from "node:fs";

execSync("npx expo export --platform web --output-dir dist", { stdio: "inherit" });
const cfg = { apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY || "", projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID || "" };
writeFileSync("dist/config.json", JSON.stringify(cfg));
writeFileSync("dist/.nojekyll", "");
console.log("dist/ is ready", cfg.projectId ? "(share pages on)" : "(no Firebase settings: share pages off)");
