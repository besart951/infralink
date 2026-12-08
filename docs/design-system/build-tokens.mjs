// Erzeugt tokens.css aus tokens.json: `node docs/design-system/build-tokens.mjs`.
// Farben folgen dem Farbschema über light-dark(); das Schema folgt dem System, ausser die App setzt
// <meta name="color-scheme" content="light|dark"> (Modern Web Guidance «dark-mode», «dark-mode-toggle»).
import { readFile, writeFile } from "node:fs/promises";

const directory = new URL("./", import.meta.url);
const tokens = JSON.parse(await readFile(new URL("tokens.json", directory), "utf8"));

const pinned = (scheme) => `:root:has(> head > meta[name="color-scheme"][content="${scheme}"])`;
const lines = [];
const out = (line = "") => lines.push(line);

out("/* InfraLink Design System — generated from tokens.json by build-tokens.mjs. Do not edit by hand. */");
out(
  '@import url("https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500;600&display=swap");',
);
out();
out("/* Standard: Systemeinstellung. Eine gewählte Einstellung steht im <meta name=\"color-scheme\">. */");
out(":root {");
out("  color-scheme: light dark;");
for (const token of tokens.color.tokens) {
  out(`  --${token.name}-light: ${token.value.light};`);
  out(`  --${token.name}-dark: ${token.value.dark};`);
  out(`  --${token.name}: light-dark(var(--${token.name}-light), var(--${token.name}-dark));`);
}
for (const token of tokens.shadow.tokens) {
  out(`  --${token.name}: ${token.value.light};`);
}
for (const group of [tokens.spacing, tokens.radius, tokens.size]) {
  for (const token of group.tokens) {
    out(`  --${token.name}: ${token.value};`);
  }
}
out(`  --font-sans: ${tokens.type.families.sans};`);
out(`  --font-mono: ${tokens.type.families.mono};`);
out("}");
out();
out(`${pinned("dark")} {`);
out("  color-scheme: dark;");
out("}");
out();
out(`${pinned("light")} {`);
out("  color-scheme: light;");
out("}");
out();
out("/* Schatten sind keine Farben und folgen dem Schema über Medienabfrage und gewählte Einstellung. */");
const darkShadows = tokens.shadow.tokens.map((token) => `  --${token.name}: ${token.value.dark};`);
out("@media (prefers-color-scheme: dark) {");
out(`  :root:not(${pinned("light").slice(":root".length)}) {`);
for (const line of darkShadows) out(`  ${line}`);
out("  }");
out("}");
out();
out(`${pinned("dark")} {`);
for (const line of darkShadows) out(line);
out("}");

await writeFile(new URL("tokens.css", directory), `${lines.join("\n")}\n`);
