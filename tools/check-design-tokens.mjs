import { readFile, readdir } from "node:fs/promises";
import { join, relative } from "node:path";

const tokenPath = "src/design/tokens.css";
const tokenCss = await readFile(tokenPath, "utf8");
const darkBlock = tokenCss.match(/:root\s*\{([\s\S]*?)\}/)?.[1];
const lightBlock = tokenCss.match(/:root\[data-theme='light'\]\s*\{([\s\S]*?)\}/)?.[1];
if (!darkBlock || !lightBlock) throw new Error("Both dark and explicit light token blocks are required.");

function tokensFrom(block) {
  return Object.fromEntries([...block.matchAll(/--([a-z-]+):\s*(#[0-9A-Fa-f]{6})\s*;/g)].map(([, name, value]) => [name, value]));
}

function overrideBlock(selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return tokenCss.match(new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\}`))?.[1] ?? "";
}

function channel(value) {
  const normalized = value / 255;
  return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
}

function luminance(color) {
  const red = Number.parseInt(color.slice(1, 3), 16);
  const green = Number.parseInt(color.slice(3, 5), 16);
  const blue = Number.parseInt(color.slice(5, 7), 16);
  return 0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue);
}

function contrast(first, second) {
  const values = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

const surfaces = ["void", "surface", "surface-raised", "surface-hi"];
const bodyText = ["text-primary", "text-secondary", "text-dim"];
const accents = ["accent-primary", "accent-secondary", "accent-tertiary", "accent-critical"];
const seeds = ["amber", "cobalt", "sage", "rose"];
const failures = [];

for (const theme of ["dark", "light"]) {
  for (const seed of seeds) {
    const base = tokensFrom(theme === "dark" ? darkBlock : lightBlock);
    const selector = theme === "dark"
      ? `:root[data-accent='${seed}']`
      : `:root[data-theme='light'][data-accent='${seed}']`;
    const palette = { ...base, ...tokensFrom(overrideBlock(selector)) };
    for (const surfaceName of surfaces) {
      for (const textName of bodyText) {
        if (!palette[textName] || !palette[surfaceName]) failures.push(`${theme}/${seed}: missing --${textName} or --${surfaceName}`);
        else if (contrast(palette[textName], palette[surfaceName]) < 4.5) failures.push(`${theme}/${seed}: --${textName} on --${surfaceName} is below 4.5:1`);
      }
      for (const accentName of accents) {
        if (!palette[accentName] || !palette[surfaceName]) failures.push(`${theme}/${seed}: missing --${accentName} or --${surfaceName}`);
        else if (contrast(palette[accentName], palette[surfaceName]) < 4.5) failures.push(`${theme}/${seed}: --${accentName} on --${surfaceName} is below 4.5:1`);
      }
    }
    if (contrast(palette["text-inverse"], palette["accent-primary"]) < 4.5) failures.push(`${theme}/${seed}: --text-inverse on --accent-primary is below 4.5:1`);
  }
}

if (/#(?:000000|FFFFFF)\b/i.test(tokenCss)) failures.push(`${tokenPath}: pure black and pure white are excluded from the palette`);

async function sourceFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await sourceFiles(path));
    else if (/\.(css|tsx?)$/.test(entry.name)) files.push(path);
  }
  return files;
}

const styleFiles = await sourceFiles("src");
for (const filePath of ["index.html", "vite.config.ts", ...styleFiles]) {
  if (relative("src/design", filePath) === "tokens.css") continue;
  const contents = await readFile(filePath, "utf8");
  if (/#(?:[0-9A-Fa-f]{3,8})\b/.test(contents)) failures.push(`${filePath}: color literals belong in ${tokenPath}`);
  if (/\b(?:linear|radial)-gradient\s*\(|backdrop-filter\s*:|filter\s*:\s*drop-shadow/i.test(contents)) failures.push(`${filePath}: gradients, blur, and drop-shadow filters are not allowed`);
}

if (failures.length > 0) {
  process.stderr.write(`${failures.map((failure) => `- ${failure}`).join("\n")}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write("Design tokens pass contrast checks for two themes and four accent seeds; app source colors are tokenized.\n");
}
