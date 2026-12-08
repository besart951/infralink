interface ImportMetaEnv {
  /** Adresse der API, z. B. https://api.infralink.ch; lokal http://localhost:3000. */
  readonly VITE_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
