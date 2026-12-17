/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Base URL of the published solo queue data, e.g. https://<project>-data.web.app/soloq/ (optional). */
  readonly VITE_SOLOQ_URL?: string;
  /** Region to load from the manifest (default na1). */
  readonly VITE_SOLOQ_REGION?: string;
}
/** The build's version, from the root package.json (set in vite.config.ts). */
declare const __APP_VERSION__: string;

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
