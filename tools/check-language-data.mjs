import { readFile } from "node:fs/promises";

const dialectsPath = "data/dialects.json";
const stagesPath = "data/stages.json";
const patternsPath = "data/patterns.json";

async function readJson(path) {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (cause) {
    throw new Error(`${path} is not valid JSON.`, { cause });
  }
}

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const [dialectData, stageData, patternData] = await Promise.all([
  readJson(dialectsPath),
  readJson(stagesPath),
  readJson(patternsPath),
]);

if (!isRecord(dialectData) || !isRecord(stageData) || !Array.isArray(patternData)) {
  throw new Error("Language data must define dialects, stages, and a pattern array.");
}

const dialectIds = Object.keys(dialectData).sort();
const stageIds = new Set(Object.keys(stageData).map(Number));
const patternIds = new Set();
const errors = [];
const countsByStage = new Map();

for (const [index, unknownPattern] of patternData.entries()) {
  const item = `pattern ${index + 1}`;
  process.stdout.write(`\r[${index + 1}/${patternData.length}] checking`);
  if (!isRecord(unknownPattern)) {
    errors.push(`${item} must be an object.`);
    continue;
  }

  const { id, stage, english, spanishByDialect, reviewedBy } = unknownPattern;
  const label = typeof id === "string" ? id : item;
  if (typeof id !== "string" || !/^p\d{4,}$/.test(id)) errors.push(`${item} has an invalid id.`);
  else if (patternIds.has(id)) errors.push(`${item} duplicates id ${id}.`);
  else patternIds.add(id);
  if (typeof stage !== "number" || !stageIds.has(stage)) errors.push(`${label} references an unknown stage.`);
  else countsByStage.set(stage, (countsByStage.get(stage) ?? 0) + 1);
  if (typeof english !== "string" || !english.trim()) errors.push(`${label} needs an English prompt.`);
  if (!isRecord(spanishByDialect)) {
    errors.push(`${label} needs a Spanish form for at least es-419.`);
  } else {
    if (typeof spanishByDialect["es-419"] !== "string" || !spanishByDialect["es-419"].trim()) {
      errors.push(`${label} needs an es-419 Spanish form (required default dialect).`);
    }
    for (const [dialectId, frame] of Object.entries(spanishByDialect)) {
      if (!dialectIds.includes(dialectId)) errors.push(`${label} references unknown dialect ${dialectId}.`);
      if (typeof frame === "string" && /[{}]/.test(frame)) errors.push(`${label}/${dialectId} has an unfinished Spanish frame.`);
    }
  }
  if (typeof reviewedBy !== "string") errors.push(`${label} needs a reviewedBy field (empty string means Experimental).`);
}
process.stdout.write("\n");

for (const dialectId of dialectIds) {
  const profile = dialectData[dialectId];
  if (!isRecord(profile)) {
    errors.push(`${dialectId} must be an object.`);
    continue;
  }
  if (typeof profile.reviewedBy !== "string") errors.push(`${dialectId} needs a reviewedBy field (empty string means Experimental).`);
  if (!Array.isArray(profile.lexicalOverrides)) errors.push(`${dialectId} needs a lexicalOverrides array.`);
}

if (errors.length > 0) {
  throw new Error(`Language data check failed:\n${errors.map((error) => `- ${error}`).join("\n")}`);
}

const summary = [...stageIds].sort((a, b) => a - b).map((stage) => `stage ${stage}: ${countsByStage.get(stage) ?? 0}`).join(", ");
process.stdout.write(`Language data passes: ${patternData.length} patterns (${summary}), ${dialectIds.length} dialects, ${stageIds.size} stages, 0 errors.\n`);
