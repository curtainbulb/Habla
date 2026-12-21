import { z } from "zod";
import { AppError, mapProviderError, recordDiagnostic } from "../core/errors";
import { validateSentence, type DialectId, type StageId } from "../core/language";
import { SentenceResultSchema, type Profile, type SentenceResult, type ValidationReport } from "../core/model";
import { addUsage, readLlmCache, readTodayUsage, writeLlmCache } from "../store/repository";
import type { HablaDatabase } from "../store/database";
import { buildRepairPrompt, buildStageRetryPrompt, buildUserPrompt, promptVersion, systemPrompt } from "./prompts/p1";
import { complete, type ProviderConfig } from "./client";

const ResponseSchema = z.object({ sentences: z.array(SentenceResultSchema).length(1) }).strict();

function keyFor(text: string, stage: StageId, dialect: DialectId, model: string): Promise<string> {
  const input = new TextEncoder().encode(`${text}\u0000${stage}\u0000${dialect}\u0000${promptVersion}\u0000${model}`);
  return crypto.subtle.digest("SHA-256", input).then((digest) => [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join(""));
}

function parseResponse(text: string): SentenceResult {
  let input: unknown;
  try {
    input = JSON.parse(text) as unknown;
  } catch (cause) {
    throw new AppError("LLM_BAD_JSON", "Provider returned malformed JSON.", { cause });
  }
  const parsed = ResponseSchema.safeParse(input);
  if (!parsed.success) throw new AppError("LLM_BAD_JSON", parsed.error.issues.slice(0, 8).map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; "));
  return parsed.data.sentences[0]!;
}

function estimateTokenCount(text: string): number {
  return Math.ceil(text.length / 4);
}

function buildValidationReport(result: SentenceResult, stage: StageId, dialect: DialectId): ValidationReport {
  // forms.json (tools/build-forms.mjs) is a ~71-verb seed, not the full ~3000-verb
  // target in section 8.1, so most verb forms will legitimately come back
  // "unverified" rather than confirmed-correct. That is working as designed: it is
  // a signal to the learner to double-check, not a claim of completeness.
  return validateSentence(result, stage, dialect);
}

export async function translateSentence(
  db: HablaDatabase,
  source: string,
  profile: Profile,
  apiKey: string,
  signal: AbortSignal,
): Promise<{ result: SentenceResult; model: string; validation: ValidationReport; cacheHit: boolean }> {
  const config: ProviderConfig = { provider: profile.provider, providerBaseUrl: profile.providerBaseUrl, providerModel: profile.providerModel };
  const key = await keyFor(source, profile.stage, profile.dialect, profile.providerModel);
  const cached = await readLlmCache(db, key);
  if (cached) {
    return { result: cached.result, model: profile.providerModel, validation: buildValidationReport(cached.result, profile.stage, profile.dialect), cacheHit: true };
  }
  const userPrompt = buildUserPrompt(profile.stage, profile.dialect, source);
  const estimatedInput = estimateTokenCount(systemPrompt + userPrompt);
  const estimatedOutput = 220;
  const projectedCost = (estimatedInput * profile.inputUsdPerMillion + estimatedOutput * profile.outputUsdPerMillion) / 1_000_000;
  const currentUsage = await readTodayUsage(db);
  if (!profile.allowBudgetOverride && currentUsage.estimatedUsd + projectedCost > profile.dailyBudgetUsd) {
    throw new AppError("LLM_OVER_BUDGET", "Estimated daily provider budget reached. Raise the limit in Settings to continue.");
  }
  let completion;
  try {
    completion = await complete({ system: systemPrompt, user: userPrompt, maxTokens: 700, apiKey, config, signal });
  } catch (error) {
    const appError = mapProviderError(error);
    recordDiagnostic(appError.code);
    throw appError;
  }
  let result: SentenceResult;
  try {
    result = parseResponse(completion.text);
  } catch (firstError) {
    if (!(firstError instanceof AppError) || firstError.code !== "LLM_BAD_JSON") throw firstError;
    let repaired;
    try {
      repaired = await complete({
        system: systemPrompt,
        user: buildRepairPrompt(userPrompt, completion.text, [firstError.message]),
        maxTokens: 700,
        apiKey,
        config,
        signal,
      });
      result = parseResponse(repaired.text);
      completion = {
        text: repaired.text,
        inputTokens: (completion.inputTokens ?? estimatedInput) + (repaired.inputTokens ?? estimatedInput),
        outputTokens: (completion.outputTokens ?? estimatedOutput) + (repaired.outputTokens ?? estimatedOutput),
      };
    } catch (secondError) {
      const appError = secondError instanceof AppError ? secondError : new AppError("LLM_BAD_JSON", "Provider response remained invalid after one repair.", { cause: secondError });
      recordDiagnostic(appError.code);
      throw appError.code === "LLM_BAD_JSON" ? appError : new AppError("LLM_BAD_JSON", "Provider response remained invalid after one repair.", { cause: appError });
    }
  }
  let validation = buildValidationReport(result, profile.stage, profile.dialect);

  // Risk register #3: when the model exceeds the requested stage, retry once
  // with an explicit correction prompt before accepting the result. If the
  // retry still fails, or the retry call itself errors, keep the original
  // result — the stage-violation badge stays visible either way, so nothing
  // is silently hidden from the learner.
  if (validation.stageViolations.length > 0) {
    try {
      const retryCompletion = await complete({
        system: systemPrompt,
        user: buildStageRetryPrompt(userPrompt, result.spanish, validation.stageViolations),
        maxTokens: 700,
        apiKey,
        config,
        signal,
      });
      const retryResult = parseResponse(retryCompletion.text);
      const retryValidation = buildValidationReport(retryResult, profile.stage, profile.dialect);
      if (retryValidation.stageViolations.length < validation.stageViolations.length) {
        result = retryResult;
        validation = retryValidation;
        completion = {
          text: retryCompletion.text,
          inputTokens: (completion.inputTokens ?? estimatedInput) + (retryCompletion.inputTokens ?? estimatedInput),
          outputTokens: (completion.outputTokens ?? estimatedOutput) + (retryCompletion.outputTokens ?? estimatedOutput),
        };
      }
    } catch {
      // Keep the original result; the stage-violation badge still shows it to the learner.
    }
  }

  const inputTokens = completion.inputTokens ?? estimatedInput;
  const outputTokens = completion.outputTokens ?? estimatedOutput;
  const cost = (inputTokens * profile.inputUsdPerMillion + outputTokens * profile.outputUsdPerMillion) / 1_000_000;
  await addUsage(db, inputTokens, outputTokens, cost);
  await writeLlmCache(db, key, result);
  return { result, model: profile.providerModel, validation, cacheHit: false };
}
