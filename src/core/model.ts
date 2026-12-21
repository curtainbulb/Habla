import { z } from "zod";

export const StageIdSchema = z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3), z.literal(4)]);
export const DialectIdSchema = z.enum(["es-419", "es-MX", "es-ES", "es-AR"]);
export const ProviderKindSchema = z.enum(["none", "anthropic", "openai", "ollama"]);
export const ThemeSchema = z.enum(["dark", "light", "system"]);
export const AccentSchema = z.enum(["amber", "cobalt", "sage", "rose"]);
export const CardKindSchema = z.enum(["recall", "cloze"]);
export type Theme = z.infer<typeof ThemeSchema>;
export type Accent = z.infer<typeof AccentSchema>;
export type CardKind = z.infer<typeof CardKindSchema>;

export const ProfileSchema = z.object({
  id: z.literal("default"),
  onboarded: z.boolean(),
  stage: StageIdSchema,
  dialect: DialectIdSchema,
  practiceModeOnly: z.boolean(),
  provider: ProviderKindSchema,
  providerBaseUrl: z.string().max(2048),
  providerModel: z.string().max(256),
  inputUsdPerMillion: z.number().min(0).max(10_000),
  outputUsdPerMillion: z.number().min(0).max(10_000),
  dailyBudgetUsd: z.number().min(0).max(10_000),
  allowBudgetOverride: z.boolean(),
  accentInsensitiveDiff: z.boolean(),
  accent: AccentSchema,
  theme: ThemeSchema,
  reducedMotion: z.boolean(),
  dailyNewLimit: z.number().int().min(0).max(100),
  dailyReviewLimit: z.number().int().min(1).max(500),
  schemaVersion: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
});
export type Profile = z.infer<typeof ProfileSchema>;

export const EntrySchema = z.object({
  id: z.string().uuid(),
  patternId: z.string().min(1).max(80).optional(),
  source: z.string().max(2000),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
  status: z.enum(["draft", "translating", "complete", "partial", "failed"]),
  doNotSend: z.boolean(),
  stage: StageIdSchema,
  dialect: DialectIdSchema,
  deletedAt: z.number().int().nonnegative().optional(),
});
export type Entry = z.infer<typeof EntrySchema>;

export const PatternSchema = z.object({
  id: z.string().regex(/^p\d{4,}$/),
  stage: StageIdSchema,
  english: z.string().min(1).max(240),
  spanishByDialect: z.object({
    "es-419": z.string().min(1).max(240),
    "es-MX": z.string().min(1).max(240).optional(),
    "es-ES": z.string().min(1).max(240).optional(),
    "es-AR": z.string().min(1).max(240).optional(),
  }).strict(),
  gloss: z.array(z.object({ es: z.string().min(1).max(80), en: z.string().min(1).max(160) })).max(40),
  tags: z.array(z.string().min(1).max(40)).max(10),
  reviewedBy: z.string().max(120),
  reviewedOn: z.string().max(40),
}).strict();
export type Pattern = z.infer<typeof PatternSchema>;

export const RegisterSchema = z.enum(["formal", "neutral", "casual", "slang"]);
export const GlossSchema = z.object({
  es: z.string().min(1).max(80),
  en: z.string().min(1).max(160),
  lemma: z.string().min(1).max(80),
  pos: z.string().min(1).max(40),
});
export const RegisterAlternativeSchema = z.object({
  es: z.string().min(1).max(240),
  register: RegisterSchema,
  use_when: z.string().min(1).max(240),
  region: z.string().max(80),
});
export const VocabItemSchema = z.object({
  lemma: z.string().min(1).max(80),
  stage: StageIdSchema,
});

export const SentenceResultSchema = z.object({
  idx: z.number().int().nonnegative(),
  simplified_english: z.string().min(1).max(2000),
  dropped_note: z.string().max(500),
  spanish: z.string().min(1).max(1200),
  gloss: z.array(GlossSchema).max(80),
  register_alternatives: z.array(RegisterAlternativeSchema).max(3),
  dialect_notes: z.array(z.string().max(240)).max(5),
  vocab: z.array(VocabItemSchema).max(40),
});
export type SentenceResult = z.infer<typeof SentenceResultSchema>;

export const ValidationReportSchema = z.object({
  unverifiedForms: z.array(z.string().max(80)).max(20),
  stageViolations: z.array(z.string().max(240)).max(10),
  dialectViolations: z.array(z.string().max(240)).max(10),
  orthographyNotes: z.array(z.string().max(240)).max(10),
});
export type ValidationReport = z.infer<typeof ValidationReportSchema>;

export const SentenceSchema = SentenceResultSchema.extend({
  spanish: z.string().max(1200),
  id: z.string().uuid(),
  entryId: z.string().uuid().optional(),
  patternId: z.string().optional(),
  source: z.enum(["journal", "pattern"]),
  english: z.string().min(1).max(2000),
  stage: StageIdSchema,
  dialect: DialectIdSchema,
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
  promptVersion: z.string().min(1).max(20),
  model: z.string().min(1).max(256),
  confirmed: z.boolean(),
  flagged: z.boolean(),
  validation: ValidationReportSchema,
  errorCode: z.string().max(80).optional(),
});
export type Sentence = z.infer<typeof SentenceSchema>;

export const SchedulerStateSchema = z.object({
  dueAt: z.number().int().nonnegative(),
  stability: z.number().nonnegative(),
  difficulty: z.number().nonnegative(),
  elapsedDays: z.number().nonnegative(),
  scheduledDays: z.number().nonnegative(),
  learningSteps: z.number().int().nonnegative(),
  reps: z.number().int().nonnegative(),
  lapses: z.number().int().nonnegative(),
  state: z.number().int().min(0).max(3),
  lastReviewAt: z.number().int().nonnegative().nullable(),
});

export const CardSchema = SchedulerStateSchema.extend({
  id: z.string().uuid(),
  sentenceId: z.string().uuid(),
  kind: CardKindSchema,
  stage: StageIdSchema,
  dialect: DialectIdSchema,
  confirmed: z.boolean(),
  suspended: z.boolean(),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
});
export type ReviewCard = z.infer<typeof CardSchema>;

export const ReviewLogSchema = z.object({
  id: z.string().uuid(),
  cardId: z.string().uuid(),
  sentenceId: z.string().uuid(),
  reviewedAt: z.number().int().nonnegative(),
  rating: z.number().int().min(1).max(4),
  ms: z.number().nonnegative(),
  elapsedDays: z.number().nonnegative(),
  scheduledDays: z.number().nonnegative(),
  previousSchedule: SchedulerStateSchema,
});
export type ReviewLog = z.infer<typeof ReviewLogSchema>;

export const LlmCacheSchema = z.object({
  key: z.string().min(1),
  result: SentenceResultSchema,
  createdAt: z.number().int().nonnegative(),
});
export type LlmCache = z.infer<typeof LlmCacheSchema>;

// "provider-key": raw LLM provider API key, used as-is.
// "sync-credentials": JSON-encoded SyncCredentials (see src/sync/types.ts) —
// which backend the user picked plus that backend's config, stored as one
// blob so adding a third adapter later doesn't need a schema migration.
export const SecretSchema = z.object({
  id: z.enum(["provider-key", "sync-credentials"]),
  value: z.string().max(8192),
  updatedAt: z.number().int().nonnegative(),
});
export type Secret = z.infer<typeof SecretSchema>;

export const DailyUsageSchema = z.object({
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  estimatedUsd: z.number().nonnegative(),
  requests: z.number().int().nonnegative(),
});
export type DailyUsage = z.infer<typeof DailyUsageSchema>;

export const CURRENT_SCHEMA_VERSION = 4;

export function createDefaultProfile(): Profile {
  return {
    id: "default",
    onboarded: false,
    stage: 0,
    dialect: "es-419",
    practiceModeOnly: false,
    provider: "none",
    providerBaseUrl: "",
    providerModel: "",
    inputUsdPerMillion: 0,
    outputUsdPerMillion: 0,
    dailyBudgetUsd: 1,
    allowBudgetOverride: false,
    accentInsensitiveDiff: false,
    accent: "amber",
    theme: "system",
    reducedMotion: false,
    dailyNewLimit: 8,
    dailyReviewLimit: 100,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    updatedAt: Date.now(),
  };
}
