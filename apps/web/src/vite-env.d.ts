interface ImportMetaEnv {
  readonly VITE_DEV_AUTO_LOGIN?: string;
  /** Adresse der API, z. B. https://api.infralink.ch; lokal http://localhost:3000. */
  readonly VITE_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
