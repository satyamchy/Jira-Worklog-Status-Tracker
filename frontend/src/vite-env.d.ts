/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Axios base URL — `/api/v1` locally (proxy) or `https://your-api.example.com/api/v1` in production. */
  readonly VITE_API_URL?: string;
  /** Vite dev-server proxy target (backend origin without `/api`). Example: `http://localhost:4000`. */
  readonly VITE_API_BASE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
