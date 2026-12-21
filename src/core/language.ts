import { PatternSchema, type DialectIdSchema, type StageIdSchema, type Pattern, type SentenceResult } from "./model";
import { z } from "zod";
import stageData from "../../data/stages.json";
import dialectData from "../../data/dialects.json";
import patternData from "../../data/patterns.json";
import formsData from "../../data/forms.json";

export type VerbForm = { lemma: string; tense: string; person: string; mood: string };
const forms = formsData as Record<string, VerbForm[]>;

/** Conjugation validator (build plan 8.1). Looks up each word of a Spanish sentence
 * that resembles a verb form against the generated forms.json seed (tools/build-forms.mjs).
 * A word is reported unverified only when it looks verb-shaped (ends like a conjugated
 * form) and is not short/common-enough to be a near-certain non-verb, to avoid flooding
 * every sentence with false positives from nouns, articles, and prepositions. */
const likelyNonVerbWords = new Set(["el", "la", "los", "las", "un", "una", "unos", "unas", "de", "del", "en", "con", "por", "para", "que", "y", "o", "a", "al", "no", "sí", "si", "muy", "más", "mi", "tu", "su", "este", "esta", "esto", "hoy", "ayer", "mañana"]);

export function unverifiedVerbForms(spanish: string): string[] {
  const words = spanish.toLocaleLowerCase("es").match(/\p{L}+/gu) ?? [];
  const unverified: string[] = [];
  const seen = new Set<string>();
  for (const word of words) {
    if (word.length < 4 || likelyNonVerbWords.has(word) || seen.has(word)) continue;
    const looksLikeVerbForm = /(?:o|as|es|a|e|amos|emos|imos|áis|éis|ís|an|en|é|í|aste|iste|ó|ió|aron|ieron|aba|abas|ábamos|abais|aban|ía|ías|íamos|íais|ían)$/.test(word);
    if (!looksLikeVerbForm) continue;
    seen.add(word);
    if (!forms[word]) unverified.push(word);
  }
  return unverified;
}

export type StageId = z.infer<typeof StageIdSchema>;
export type DialectId = z.infer<typeof DialectIdSchema>;

export type StageSpec = { label: string; allowedTenses: string[]; allowedStructures: string[]; maxWords: number; newItemsPerEntry: number; forbid: string[] };
export const stages: Record<StageId, StageSpec> = stageData as Record<StageId, StageSpec>;
export const patterns: Pattern[] = z.array(PatternSchema).parse(patternData);

export type DialectDetails = {
  label: string;
  pronouns: string;
  note: string;
  lexicalOverrides: { neutral: string; local: string; note: string }[];
  reviewedBy: string;
  reviewedOn: string;
};
export const dialects = dialectData as Record<DialectId, DialectDetails>;

export function isReviewedDialect(dialect: DialectId): boolean {
  return dialects[dialect].reviewedBy.trim().length > 0;
}

export function splitSentences(text: string): string[] {
  const normalized = text.normalize("NFC").replace(/\s+/g, " ").trim();
  if (!normalized) return [];
  const protectedText = normalized.replace(/\b(Mr|Mrs|Ms|Dr|Prof|St|vs|e\.g|i\.e)\./gi, "$1<DOT>");
  if ("Segmenter" in Intl) {
    const segmenter = new Intl.Segmenter("en", { granularity: "sentence" });
    const parts = [...segmenter.segment(protectedText)].map(({ segment }) => segment.replaceAll("<DOT>", ".").trim()).filter(Boolean);
    if (parts.length > 0) return parts;
  }
  return protectedText.split(/(?<=[.!?])\s+(?=[A-Z0-9“"'])/).map((part) => part.replaceAll("<DOT>", ".").trim()).filter(Boolean);
}

export type DiffToken = { word: string; kind: "match" | "missing" | "extra" | "accent" };

function stripAccents(word: string): string {
  return word.normalize("NFC").toLocaleLowerCase("es").normalize("NFD").replace(/\p{Diacritic}/gu, "");
}

function normalizeWord(word: string): string {
  return word.normalize("NFC").toLocaleLowerCase("es");
}

/** Normalized-token Levenshtein diff. Shared by cloze-answer checking and the
 * typed-attempt comparison (build plan 2.4, 8.5) — one implementation, two call sites.
 * Alignment (the LCS table) always ignores accents, so an accent-only difference is
 * recognized as a near-match rather than reported as one missing word plus one extra
 * word; `ignoreAccents` only controls whether that near-match is then reported as a
 * full "match" or as the weaker "accent" kind. */
export function diffTokens(target: string, attempt: string, ignoreAccents = false): DiffToken[] {
  const targetWords = target.match(/[\p{L}\p{M}]+|[^\s\p{L}\p{M}]/gu) ?? [];
  const attemptWords = attempt.match(/[\p{L}\p{M}]+|[^\s\p{L}\p{M}]/gu) ?? [];
  const targetStripped = targetWords.map(stripAccents);
  const attemptStripped = attemptWords.map(stripAccents);
  const targetExact = targetWords.map(normalizeWord);
  const attemptExact = attemptWords.map(normalizeWord);
  const table = Array.from({ length: targetWords.length + 1 }, () => Array<number>(attemptWords.length + 1).fill(0));
  for (let i = targetWords.length - 1; i >= 0; i -= 1) {
    for (let j = attemptWords.length - 1; j >= 0; j -= 1) {
      table[i]![j] = targetStripped[i] === attemptStripped[j]
        ? table[i + 1]![j + 1]! + 1
        : Math.max(table[i + 1]![j]!, table[i]![j + 1]!);
    }
  }
  const result: DiffToken[] = [];
  let i = 0;
  let j = 0;
  while (i < targetWords.length || j < attemptWords.length) {
    if (i < targetWords.length && j < attemptWords.length && targetStripped[i] === attemptStripped[j]) {
      const exact = targetExact[i] === attemptExact[j];
      const kind = exact || ignoreAccents ? "match" : "accent";
      result.push({ word: attemptWords[j]!, kind });
      i += 1;
      j += 1;
    } else if (i < targetWords.length && (j >= attemptWords.length || table[i + 1]![j]! >= table[i]![j + 1]!)) {
      result.push({ word: targetWords[i]!, kind: "missing" });
      i += 1;
    } else {
      result.push({ word: attemptWords[j]!, kind: "extra" });
      j += 1;
    }
  }
  return result;
}

/** Stage-coverage validator (build plan 8.2): flags Spanish output that exceeds
 * the stage's word budget or uses forms outside its allowed tenses/structures. */
export function stageCoverageNotes(spanish: string, stage: StageId): string[] {
  const notes: string[] = [];
  const spec = stages[stage];
  const wordCount = spanish.trim().split(/\s+/).filter(Boolean).length;
  if (wordCount > spec.maxWords) notes.push(`Longer than the stage ${stage} guide of ${spec.maxWords} words.`);
  if (!spec.allowedTenses.includes("subjunctive") && /\b(sea|seas|seamos|sean|esté|estés|estemos|estén|tenga|tengas|tengamos|tengan)\b/i.test(spanish)) {
    notes.push("Subjunctive forms appear outside their stage.");
  }
  if (!spec.allowedTenses.includes("preterite") && !spec.allowedTenses.includes("imperfect") && /\b(fui|fue|fuimos|tuve|tuvo|tuvimos|era|eran|hacía)\b/i.test(spanish)) {
    notes.push("Past-tense forms appear outside their stage.");
  }
  if (!spec.allowedTenses.includes("present perfect") && /\b(ha|han|he|hemos|habéis)\s+\w+(ado|ido)\b/i.test(spanish)) {
    notes.push("Compound past appears outside its stage.");
  }
  return notes;
}

/** Dialect validator (build plan 8.3): rule-driven from dialect profile data, not prose. */
export function dialectViolationNotes(spanish: string, dialect: DialectId): string[] {
  const notes: string[] = [];
  if (dialect !== "es-ES" && /\b(vosotros|vosotras|os|vuestro|vuestra|vuestros|vuestras)\b/i.test(spanish)) {
    notes.push("Spain plural forms (vosotros) appear in a non-Spain dialect.");
  }
  if (dialect !== "es-AR" && /\b(vos|tenés|sos|querés|hablás)\b/i.test(spanish)) {
    notes.push("Argentine voseo appears in a non-Argentina dialect.");
  }
  const words = new Set(spanish.toLocaleLowerCase("es").match(/\p{L}+/gu) ?? []);
  for (const [otherId, otherProfile] of Object.entries(dialects) as [DialectId, DialectDetails][]) {
    if (otherId === dialect) continue;
    for (const override of otherProfile.lexicalOverrides) {
      const localTerm = override.local.toLocaleLowerCase("es");
      const usesLocalHere = dialects[dialect].lexicalOverrides.some((o) => o.neutral === override.neutral && o.local.toLocaleLowerCase("es") === localTerm);
      if (!usesLocalHere && words.has(localTerm)) notes.push(`"${override.local}" is a ${otherId} regionalism; expected "${override.neutral}" or this dialect's own term.`);
    }
  }
  return notes;
}

/** Orthography validator (build plan 8.4): NFC normalization and inverted punctuation. */
export function orthographyNotes(spanish: string): string[] {
  const notes: string[] = [];
  if (spanish !== spanish.normalize("NFC")) notes.push("Text is not NFC-normalized.");
  const hasQuestion = /\?/.test(spanish);
  const hasInvertedQuestion = /¿/.test(spanish);
  if (hasQuestion && !hasInvertedQuestion) notes.push("Missing opening inverted question mark (¿).");
  const hasExclaim = /!/.test(spanish);
  const hasInvertedExclaim = /¡/.test(spanish);
  if (hasExclaim && !hasInvertedExclaim) notes.push("Missing opening inverted exclamation mark (¡).");
  return notes;
}

export function validateSentence(result: SentenceResult, stage: StageId, dialect: DialectId): { unverifiedForms: string[]; stageViolations: string[]; dialectViolations: string[]; orthographyNotes: string[] } {
  return {
    unverifiedForms: unverifiedVerbForms(result.spanish),
    stageViolations: stageCoverageNotes(result.spanish, stage),
    dialectViolations: dialectViolationNotes(result.spanish, dialect),
    orthographyNotes: orthographyNotes(result.spanish),
  };
}
