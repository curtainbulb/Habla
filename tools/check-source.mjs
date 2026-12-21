import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

async function collect(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await collect(path));
    else if (/\.(?:ts|tsx)$/.test(entry.name)) files.push(path);
  }
  return files;
}

const failures = [];
for (const path of await collect("src")) {
  const source = await readFile(path, "utf8");
  if (/(?:\bany\s*\[\s*\]|\bany\s*[|&>;,)]|:\s*any\b|\bas\s+any\b)/.test(source)) failures.push(`${path}: avoid the any type`);
  if (/\binnerHTML\b|dangerouslySetInnerHTML/.test(source)) failures.push(`${path}: HTML must be rendered as text nodes`);
  if (/console\.(?:log|debug|info|warn|error)\s*\(/.test(source)) failures.push(`${path}: remove console output from the application`);
}

const headers = await readFile("public/_headers", "utf8");
if (/microphone=\(\s*self\s*\)/.test(headers)) {
  failures.push("public/_headers: microphone permission must stay revoked (microphone=()) — voice was removed, see docs/adr/0003-local-speech-model.md");
}

if (failures.length) {
  process.stderr.write(`${failures.map((failure) => `- ${failure}`).join("\n")}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write("Source gates pass: no any types, unsafe HTML sinks, console output, or stale microphone permission.\n");
}
