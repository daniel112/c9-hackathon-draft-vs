import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const STATS = fileURLToPath(new URL("../../generated/stats.json", import.meta.url));
/** Solo queue stats (optional): generated/stats-soloq-{platform}.json, NA by default. */
const SOLOQ_PLATFORM = process.env.SOLOQ_PLATFORM ?? "na1";
const SOLOQ = fileURLToPath(new URL(`../../generated/stats-soloq-${SOLOQ_PLATFORM}.json`, import.meta.url));
/** Minimap simulation data (GRID-derived, committed; optional). */
const POSITIONS = fileURLToPath(new URL("../../generated/positions.json", import.meta.url));
const ICONS = fileURLToPath(new URL("../../generated/icons/", import.meta.url));
const MISSING = "generated/stats.json not found. Run `npm run stats` from the repo root first.";
/** Champion ids are GRID UUIDs or riot-{key}; nothing else is served. */
const ICON_NAME = /^[A-Za-z0-9-]+\.png$/;
/** Champion splash art for the draft banners: generated/icons/splash/{championId}.jpg (Riot art, committed). */
const SPLASH = ICONS + "splash/";
const SPLASH_NAME = /^[A-Za-z0-9-]+\.jpg$/;
/** Pro team logos, {team_id}.png. Committed images; `npm run team-logos` adds missing ones (see docs/data.md). */
const TEAM_LOGOS = fileURLToPath(new URL("../../team-logos/", import.meta.url));

/** Serves generated/stats.json and generated/icons/ in dev and copies them into the build (both committed; see CLAUDE.md → Data license rules). */
function statsJson(): Plugin {
  return {
    name: "draft-vs-stats",
    configureServer(server) {
      server.middlewares.use("/stats.json", (_req, res) => {
        if (!existsSync(STATS)) {
          res.statusCode = 404;
          res.end(MISSING);
          return;
        }
        res.setHeader("Content-Type", "application/json");
        res.end(readFileSync(STATS));
      });
      server.middlewares.use("/positions.json", (_req, res) => {
        if (!existsSync(POSITIONS)) {
          res.statusCode = 404;
          res.end("No positions.json. Run `npm run stats` (full build) first.");
          return;
        }
        res.setHeader("Content-Type", "application/json");
        res.end(readFileSync(POSITIONS));
      });
      server.middlewares.use("/stats-soloq.json", (_req, res) => {
        if (!existsSync(SOLOQ)) {
          res.statusCode = 404;
          res.end("No solo queue stats. Run `npm run crawl-soloq` and `npm run stats-soloq`.");
          return;
        }
        res.setHeader("Content-Type", "application/json");
        res.end(readFileSync(SOLOQ));
      });
      server.middlewares.use("/team-logos", (req, res) => {
        const name = basename((req.url ?? "").split("?")[0]!);
        const file = TEAM_LOGOS + name;
        if (!ICON_NAME.test(name) || !existsSync(file)) {
          res.statusCode = 404;
          res.end();
          return;
        }
        res.setHeader("Content-Type", "image/png");
        res.end(readFileSync(file));
      });
      // Registered before "/icons" so splash requests don't fall into the icon handler.
      server.middlewares.use("/icons/splash", (req, res) => {
        const name = basename((req.url ?? "").split("?")[0]!);
        const file = SPLASH + name;
        if (!SPLASH_NAME.test(name) || !existsSync(file)) {
          res.statusCode = 404;
          res.end();
          return;
        }
        res.setHeader("Content-Type", "image/jpeg");
        res.setHeader("Cache-Control", "max-age=3600");
        res.end(readFileSync(file));
      });
      server.middlewares.use("/icons", (req, res) => {
        const name = basename((req.url ?? "").split("?")[0]!);
        const file = ICONS + name;
        if (!ICON_NAME.test(name) || !existsSync(file)) {
          res.statusCode = 404;
          res.end();
          return;
        }
        res.setHeader("Content-Type", "image/png");
        res.setHeader("Cache-Control", "max-age=3600");
        res.end(readFileSync(file));
      });
    },
    generateBundle() {
      if (!existsSync(STATS)) this.error(MISSING);
      this.emitFile({ type: "asset", fileName: "stats.json", source: readFileSync(STATS) });
      if (existsSync(POSITIONS)) this.emitFile({ type: "asset", fileName: "positions.json", source: readFileSync(POSITIONS) });
      else this.warn("No generated/positions.json; the result screen will show the text simulation only.");
      if (existsSync(SOLOQ)) this.emitFile({ type: "asset", fileName: "stats-soloq.json", source: readFileSync(SOLOQ) });
      else this.warn(`No solo queue stats at ${SOLOQ}; the Solo queue option will be unavailable.`);
      const icons = existsSync(ICONS) ? readdirSync(ICONS).filter((f) => ICON_NAME.test(f)) : [];
      if (!icons.length) this.warn("No champion icons in generated/icons. Run `npm run icons`; the app will show initials.");
      for (const f of icons) this.emitFile({ type: "asset", fileName: `icons/${f}`, source: readFileSync(ICONS + f) });
      const splashes = existsSync(SPLASH) ? readdirSync(SPLASH).filter((f) => SPLASH_NAME.test(f)) : [];
      for (const f of splashes) this.emitFile({ type: "asset", fileName: `icons/splash/${f}`, source: readFileSync(SPLASH + f) });
      const logos = existsSync(TEAM_LOGOS) ? readdirSync(TEAM_LOGOS).filter((f) => ICON_NAME.test(f)) : [];
      for (const f of logos) this.emitFile({ type: "asset", fileName: `team-logos/${f}`, source: readFileSync(TEAM_LOGOS + f) });
    },
  };
}

/** The build's version: the root package.json's (bump it for each release; the Data panel shows it). */
const VERSION = (JSON.parse(readFileSync(fileURLToPath(new URL("../../package.json", import.meta.url)), "utf8")) as { version?: string }).version ?? "dev";

export default defineConfig({
  plugins: [react(), tailwindcss(), statsJson()],
  define: { __APP_VERSION__: JSON.stringify(VERSION) },
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  // One .env at the repo root. Only VITE_* variables reach the browser (RIOT_API_KEY never does).
  envDir: fileURLToPath(new URL("../..", import.meta.url)),
  server: { port: 5173 },
  preview: { port: 4173 },
});
