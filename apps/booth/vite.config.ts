import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const STATS = fileURLToPath(new URL("../../generated/stats.json", import.meta.url));
const MISSING = "generated/stats.json not found. Run `npm run stats` from the repo root first.";

/** Serves generated/stats.json at /stats.json in dev and copies it into the build (it stays git-ignored). */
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
    },
    generateBundle() {
      if (!existsSync(STATS)) this.error(MISSING);
      this.emitFile({ type: "asset", fileName: "stats.json", source: readFileSync(STATS) });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), statsJson()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  server: { port: 5173 },
  preview: { port: 4173 },
});
