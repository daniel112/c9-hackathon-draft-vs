#!/usr/bin/env node
/**
 * Points this repo at your Firebase project: writes .firebaserc with the two Hosting targets.
 *
 *   npm run firebase:setup -- <projectId> [dataSiteId]
 *
 * app  → <projectId>            (the booth app, deployed later)
 * data → <dataSiteId>           (solo queue stats only; default "<projectId>-data")
 *
 * Also keeps a "demo-draft-vs" mapping so the local emulator works with no real project.
 * It creates nothing on Firebase; it prints the one-time commands to run yourself.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const [projectId, dataSite = projectId && `${projectId}-data`] = process.argv.slice(2);
if (!projectId || !/^[a-z0-9-]{6,30}$/.test(projectId)) {
  console.error("Usage: npm run firebase:setup -- <projectId> [dataSiteId]");
  process.exit(1);
}

const file = resolve(import.meta.dirname, "../.firebaserc");
const rc = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
rc.projects = { ...rc.projects, default: projectId };
rc.targets = {
  ...rc.targets,
  "demo-draft-vs": { hosting: { app: ["demo-draft-vs"], data: ["demo-draft-vs-data"] } },
  [projectId]: { hosting: { app: [projectId], data: [dataSite] } },
};
writeFileSync(file, JSON.stringify(rc, null, 2) + "\n");

console.log(`Wrote .firebaserc: project ${projectId}, data site ${dataSite}.

One-time, if the data site doesn't exist yet:
  npx firebase hosting:sites:create ${dataSite} --project ${projectId}

Then publish solo queue stats:
  npm run publish-soloq

and set this in .env for the app:
  VITE_SOLOQ_URL=https://${dataSite}.web.app/soloq/`);
