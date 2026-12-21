import { gzipSync } from "node:zlib";
import { readFile, stat } from "node:fs/promises";

const html = await readFile("dist/index.html", "utf8");
const entry = html.match(/<script[^>]+src="\.\/([^"]+\.js)"/);
if (!entry?.[1]) throw new Error("Production HTML does not reference one entry script.");
const bytes = await readFile(`dist/${entry[1]}`);
const gzipBytes = gzipSync(bytes).byteLength;
const sourceBytes = (await stat(`dist/${entry[1]}`)).size;
const budget = 120 * 1024;
process.stdout.write(`Initial JavaScript: ${sourceBytes} bytes raw, ${gzipBytes} bytes gzip (budget ${budget}).\n`);
if (gzipBytes > budget) process.exitCode = 1;
