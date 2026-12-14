import { readFile, stat } from "node:fs/promises";
import { compareT12 } from "./t12-compare.ts";

async function readText(path: string): Promise<string> {
  const bytes = await readFile(path);
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

async function run(args: ReadonlyArray<string>) {
  const [source, target] = args;
  if (args.length !== 2 || !source || !target) {
    return { ok: false, error: "TWO_FILES_REQUIRED" };
  }
  try {
    const a = await stat(source, { bigint: true });
    const b = await stat(target, { bigint: true });
    if (a.dev === b.dev && a.ino === b.ino) {
      return { ok: false, error: "SAME_FILE" };
    }
    return compareT12(JSON.parse(await readText(source)), JSON.parse(await readText(target)));
  } catch {
    return { ok: false, error: "INPUT_UNREADABLE" };
  }
}

const result = await run(process.argv.slice(2));
process.stdout.write(JSON.stringify(result) + "\n");
process.exitCode = result.ok ? 0 : 1;
