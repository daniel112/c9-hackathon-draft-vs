import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const STATS = fileURLToPath(new URL("../../generated/stats.json", import.meta.url));
const ICONS = fileURLToPath(new URL("../../generated/icons/", import.meta.url));
const MISSING = "generated/stats.json not found. Run `npm run stats` from the repo root first.";
/** Champion ids are GRID UUIDs or riot-{key}; nothing else is served. */
const ICON_NAME = /^[A-Za-z0-9-]+\.png$/;

/** Serves generated/stats.json and generated/icons/ in dev and copies them into the build (both stay git-ignored). */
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
      const icons = existsSync(ICONS) ? readdirSync(ICONS).filter((f) => ICON_NAME.test(f)) : [];
      if (!icons.length) this.warn("No champion icons in generated/icons. Run `npm run icons`; the app will show initials.");
      for (const f of icons) this.emitFile({ type: "asset", fileName: `icons/${f}`, source: readFileSync(ICONS + f) });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), statsJson()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  server: { port: 5173 },
  preview: { port: 4173 },
});
