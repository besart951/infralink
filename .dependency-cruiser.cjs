/**
 * Architekturgrenzen nach ADR 0002 (Monorepo) und AGENTS.md.
 * Prüfen mit `vp run architecture:check`.
 * @type {import("dependency-cruiser").IConfiguration}
 */
module.exports = {
  forbidden: [
    {
      name: "no-circular",
      severity: "error",
      comment: "Zyklische Abhängigkeiten machen Module untrennbar.",
      from: {},
      to: { circular: true },
    },
    {
      name: "packages-not-to-apps",
      severity: "error",
      comment: "Abhängigkeiten zeigen nur von apps/* zu packages/*, nie umgekehrt (ADR 0002).",
      from: { path: "^packages/" },
      to: { path: "^apps/" },
    },
    {
      name: "apps-independent",
      severity: "error",
      comment: "Frontend und Backend importieren einander nie direkt; sie teilen nur packages/*.",
      from: { path: "^apps/([^/]+)/" },
      to: { path: "^apps/", pathNot: "^apps/$1/" },
    },
    {
      name: "domain-is-pure",
      severity: "error",
      comment:
        "packages/domain ist reine Fachlogik ohne React, NestJS, Drizzle oder Node-APIs (AGENTS.md).",
      from: { path: "^packages/domain/src/" },
      to: { path: "(^|/)node_modules/(react|react-dom|@nestjs|drizzle-orm|pg)(/|$)|^node:" },
    },
    {
      name: "no-unlisted-or-unresolvable",
      severity: "error",
      comment:
        "Jeder Import muss auflösbar sein und im package.json des Pakets stehen (z. B. kein react in packages/domain).",
      from: {},
      to: { dependencyTypes: ["npm-no-pkg", "npm-unknown", "unknown", "undetermined"] },
    },
    {
      name: "domain-no-other-packages",
      severity: "error",
      comment: "packages/domain hängt von keinem anderen Paket des Monorepos ab.",
      from: { path: "^packages/domain/" },
      to: { path: "^packages/(?!domain/)" },
    },
    {
      name: "no-orphans",
      severity: "warn",
      comment: "Dateien, die niemand importiert, sind meist toter Code.",
      from: {
        orphan: true,
        pathNot: [
          String.raw`(^|/)\.[^/]+\.(js|cjs|mjs|ts|json)$`,
          String.raw`\.d\.ts$`,
          String.raw`(^|/)(vite|vitest|drizzle)\.config\.ts$`,
          String.raw`\.test\.tsx?$`,
          "/tests/",
          String.raw`/main\.tsx?$`,
        ],
      },
      to: {},
    },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    exclude: { path: "(^|/)(dist|node_modules|coverage)/" },
    tsPreCompilationDeps: true,
    combinedDependencies: true,
    // Workspace-Pakete zeigen auf ihre Quellen; als Symlink in node_modules gelten sie als gelistete npm-Abhängigkeit.
    preserveSymlinks: true,
    tsConfig: { fileName: "tsconfig.json" },
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "require", "node", "default", "types"],
    },
  },
};
