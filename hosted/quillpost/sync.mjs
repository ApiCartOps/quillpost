// Copy the code shared with the local package into ./shared, so this folder deploys on its own.
import fs from "node:fs";

const from = new URL("../../src/", import.meta.url);
const to = new URL("./shared/", import.meta.url);
if (fs.existsSync(from)) {
  fs.mkdirSync(to, { recursive: true });
  for (const f of ["styles.js", "build.js"]) fs.copyFileSync(new URL(f, from), new URL(f, to));
} else if (!fs.existsSync(new URL("build.js", to))) {
  throw new Error("Shared code is missing: run `node sync.mjs` from a full checkout first.");
}
