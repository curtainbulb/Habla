import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { DialectId, StageId } from "../core/language";
import { dialects, diffTokens, patterns, splitSentences, stages } from "../core/language";
import type { Entry, Profile, ReviewCard, Sentence } from "../core/model";
import { runEntryTranslation } from "../providers/run-entry";
import { addPatternToReview, confirmSentence, deleteEntry, dueCards, finishEntry, getEntry, getSentence, hasSecret, listCards, listEntries, listSentences, listTrashedEntries, LLM_CACHE_RETENTION_MS, loadSecret, markSentenceWrong, purgeDeletedEntries, purgeStaleCache, restoreEntry, reviewCard, saveDraft, setEntryStatus, shouldRemindExport, startEntry, TRASH_RETENTION_MS, undoLastRating } from "../store/repository";
import type { HablaDatabase } from "../store/database";
import { previewIntervalMs } from "../srs/scheduler";
import { GridPaper } from "./GridPaper";

type CommonProps = { db: HablaDatabase; profile: Profile; onNavigate: (route: string) => void; onStoreChange: () => Promise<void> };

function requestPersistentStorage(): void {
  if (navigator.storage?.persist) void navigator.storage.persist();
}

export function lapsingCardsForProgress(cards: ReviewCard[], sentences: Sentence[]): { cardId: string; spanish: string; lapses: number }[] {
  const sentenceById = new Map(sentences.map((sentence) => [sentence.id, sentence]));
  return cards
    .filter((card) => card.confirmed && card.lapses > 0)
    .map((card) => ({ cardId: card.id, spanish: sentenceById.get(card.sentenceId)?.spanish ?? "", lapses: card.lapses }))
    .filter((entry) => entry.spanish)
    .sort((a, b) => b.lapses - a.lapses)
    .slice(0, 10);
}

function describeStage(stage: StageId): string {
  const spec = stages[stage];
  const tenses = spec.allowedTenses.join(", ");
  return `Sentences stay at ${spec.maxWords} words or fewer and use ${tenses} tense${spec.allowedTenses.length === 1 ? "" : "s"}. You can change this anytime in Settings.`;
}

export function WelcomeScreen({ profile, onProfileChange, onNavigate }: { profile: Profile; onProfileChange: (profile: Profile) => Promise<unknown>; onNavigate: (route: string) => void }) {
  const routeStep = Number(window.location.hash.split("/").at(-1) ?? "1");
  const [step, setStep] = useState(Number.isFinite(routeStep) && routeStep >= 1 && routeStep <= 3 ? routeStep : 1);
  const [draft, setDraft] = useState(profile);
  const syncedProfile = useRef(profile);
  useEffect(() => {
    // Sync only when the profile object changes externally. The mount run must
    // not overwrite edits made before Preact flushed this deferred effect.
    if (syncedProfile.current !== profile) {
      syncedProfile.current = profile;
      setDraft(profile);
    }
  }, [profile]);
  const continueStep = async () => {
    if (step < 3) {
      const nextStep = step + 1;
      setStep(nextStep);
      onNavigate(`/welcome/${nextStep}`);
      return;
    }
    await onProfileChange({ ...draft, onboarded: true });
    onNavigate("/");
  };
  return (
    <main class="welcome-view">
      <div class="welcome-mark"><span class="wordmark-mark" aria-hidden="true" /> HABLA <span class="welcome-step">Step {step} of 3</span></div>
      {step === 1 && <section class="welcome-copy"><span class="screen-kicker">A daily language journal</span><h1>Build Spanish from your real life.</h1><p>Write in English. Habla gives you clear Spanish sentences, then helps you remember them over time.</p><div class="note-band"><p>Your journal lives in this browser. Habla has no account, analytics, or telemetry.</p></div></section>}
      {step === 2 && <section class="welcome-copy"><span class="screen-kicker">Your starting point</span><h1>Choose a pace and dialect.</h1><p>These settings guide new entries. You can change them later.</p><label class="field-label" for="welcome-stage">Current stage</label><select id="welcome-stage" value={draft.stage} onChange={(event) => setDraft({ ...draft, stage: Number(event.currentTarget.value) as StageId })}>{([0, 1, 2, 3, 4] as StageId[]).map((stage) => <option value={stage} key={stage}>{stage} · {stages[stage].label}</option>)}</select><p class="field-help">{describeStage(draft.stage)}</p><label class="field-label" for="welcome-dialect">Target dialect</label><select id="welcome-dialect" value={draft.dialect} onChange={(event) => setDraft({ ...draft, dialect: event.currentTarget.value as DialectId })}>{Object.entries(dialects).map(([id, dialect]) => <option value={id} key={id}>{dialect.label} · {dialect.pronouns}</option>)}</select><p class="field-help">Dialect examples are experimental and need review by native speakers.</p></section>}
      {step === 3 && <section class="welcome-copy"><span class="screen-kicker">Your choice, each time</span><h1>Text leaves only when you choose.</h1><p>Translation needs a provider you configure. Habla sends the selected entry directly to it, and only after you choose Translate.</p><div class="note-band"><p>You can keep any entry on this device, export a backup, or delete local data in Settings.</p></div></section>}
      <div class="welcome-controls"><div class="step-track" aria-label={`Setup step ${step} of 3`}>{[1, 2, 3].map((index) => <span key={index} class={index <= step ? "is-on" : ""} />)}</div><button class="button primary" type="button" onClick={() => void continueStep()}>{step === 3 ? "Start using Habla" : "Continue"}</button><button class="button quiet" type="button" onClick={async () => { await onProfileChange({ ...draft, onboarded: true }); onNavigate("/"); }}>Skip setup</button></div>
    </main>
  );
}

export function CaptureScreen({ db, profile, onNavigate, onStoreChange }: CommonProps) {
  const [draft, setDraft] = useState("");
  const [doNotSend, setDoNotSend] = useState(false);
  const [working, setWorking] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number; source?: string; spanish?: string; error?: string } | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  const [apiKeyPresent, setApiKeyPresent] = useState(false);
  const [exportReminder, setExportReminder] = useState(false);
  const abortController = useRef<AbortController | null>(null);

  useEffect(() => { void shouldRemindExport(db).then(setExportReminder); }, [db]);

  useEffect(() => {
    void db.entries.where("status").equals("draft").first().then((saved) => {
      if (saved) {
        setDraft(saved.source);
        setDoNotSend(saved.doNotSend);
      }
    });
  }, [db]);

  useEffect(() => { void hasSecret(db).then(setApiKeyPresent); }, [db]);

  useEffect(() => {
    if (!draft.trim()) return;
    const timer = window.setTimeout(() => void saveDraft(db, draft, profile, doNotSend), 1000);
    return () => window.clearTimeout(timer);
  }, [db, draft, profile, doNotSend]);

  useEffect(() => () => { abortController.current?.abort(); }, []);

  const sources = useMemo(() => splitSentences(draft), [draft]);
  const providerReady = profile.provider !== "none" && Boolean(profile.providerModel) && (profile.provider === "ollama" || apiKeyPresent);
  const offlineBlocked = !navigator.onLine && profile.provider !== "ollama";
  const submitReason = doNotSend ? "" : profile.provider === "none" ? "Choose a provider in Settings." : !profile.providerModel ? "Select a model in Settings." : offlineBlocked ? "Offline. Save this entry, or use a local provider." : !providerReady ? "Add an API key in Settings." : !draft.trim() ? "Write something first." : sources.length > 20 ? "Break this into 20 sentences or fewer." : "";
  const estimatedCostUsd = useMemo(() => {
    const perSentenceInputTokens = Math.ceil((draft.length / Math.max(sources.length, 1) + 400) / 4);
    const perSentenceOutputTokens = 220;
    return sources.length * (perSentenceInputTokens * profile.inputUsdPerMillion + perSentenceOutputTokens * profile.outputUsdPerMillion) / 1_000_000;
  }, [draft, sources.length, profile.inputUsdPerMillion, profile.outputUsdPerMillion]);

  const submit = async () => {
    if (!draft.trim() || (!doNotSend && sources.length > 20) || working) return;
    setErrorMessage("");
    const entry = await startEntry(db, draft, profile, doNotSend);
    requestPersistentStorage();
    setWorking(!doNotSend);
    if (doNotSend) {
      await setEntryStatus(db, entry.id, "complete");
      await onStoreChange();
      onNavigate(`/entry/${entry.id}`);
      return;
    }
    const apiKey = await loadSecret(db);
    const controller = new AbortController();
    abortController.current = controller;
    setProgress({ done: 0, total: sources.length });
    try {
      await runEntryTranslation(db, entry, profile, apiKey, controller.signal, ({ completed, total, sentence, error }) => {
        setProgress({ done: completed, total, source: sentence?.english, spanish: sentence?.spanish, error: error?.message });
      });
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Translation could not start. Your entry is saved.");
      await finishEntry(db, entry.id);
    } finally {
      abortController.current = null;
      setWorking(false);
      await onStoreChange();
      onNavigate(`/entry/${entry.id}`);
    }
  };

  return (
    <main class="capture-view">
      <GridPaper />
      <div class="capture-inner">
        <div class="capture-prompt">
          <span class="screen-kicker">A daily language journal</span>
          <h1>Tell me about your day.</h1>
          <p>Start in English. Build Spanish one clear sentence at a time.</p>
        </div>
        <div class="writing-surface">
          <label class="field-label" for="journal-entry">Today, in your words</label>
          <textarea id="journal-entry" class="journal-entry" rows={4} maxLength={2000} placeholder="I made breakfast and walked by the river…" spellcheck={false} value={draft} onInput={(event) => setDraft(event.currentTarget.value)} aria-describedby="entry-hint" />
          <div class="entry-meta"><span id="entry-hint">Autosaved on this device. Nothing is sent until you choose Translate.</span>{draft.length > 0 && <span aria-live="polite">{draft.length.toLocaleString()} / 2,000</span>}</div>
        </div>
        <div class="capture-actions">
          <label class="check-row send-choice"><input type="checkbox" checked={doNotSend} onChange={(event) => setDoNotSend(event.currentTarget.checked)} /><span>Keep this entry on this device</span></label>
          {!doNotSend && !working && providerReady && sources.length > 0 && <p class="field-help">{sources.length} sentence{sources.length === 1 ? "" : "s"} to {profile.provider} · ~${estimatedCostUsd.toFixed(4)} estimated</p>}
          {working ? (
            <div class="working-panel" aria-live="polite"><progress class="progress-meter" value={progress?.done ?? 0} max={progress?.total ?? Math.max(sources.length, 1)} /><div class="info-row"><span>Translating</span><span>{progress?.done ?? 0} / {progress?.total ?? sources.length}</span></div>{progress?.source && <p class="working-source">{progress.source}</p>}{progress?.spanish && <p class="working-spanish" lang="es">{progress.spanish}</p>}{progress?.error && <p class="inline-error">{progress.error}</p>}<button class="button quiet" type="button" onClick={() => abortController.current?.abort()}>Stop here</button></div>
          ) : (
            <button class="button primary" type="button" onClick={() => void submit()} disabled={!draft.trim() || (!doNotSend && Boolean(submitReason)) || working}>
              <span>{doNotSend ? "Save on device" : "Begin entry"}</span>
            </button>
          )}
          {submitReason && !working && <p class="action-reason">{submitReason}</p>}
          {errorMessage && <p class="inline-error" role="alert">{errorMessage}</p>}
        </div>
        {(profile.practiceModeOnly || profile.provider === "none") && !working && <div class="note-band"><span class="note-mark">i</span><p>No key? <a href="#/progress">Practice with the pattern bank</a> instead — no network calls, fully offline. {profile.provider === "none" && <a href="#/settings/providers">Add a provider</a>} to journal freely later.</p></div>}
        {exportReminder && !working && <div class="note-band is-warning"><span class="note-mark">!</span><p>It's been a while since your last backup. Browser storage can be cleared by the system — <a href="#/settings/data">export a backup</a> to be safe.</p></div>}
      </div>
    </main>
  );
}

export function EntryScreen({ db, profile, entryId, onNavigate, onStoreChange }: CommonProps & { entryId: string }) {
  const [entry, setEntry] = useState<Entry | null>(null);
  const [sentences, setSentences] = useState<Sentence[]>([]);
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [sending, setSending] = useState(false);
  const [apiKeyPresent, setApiKeyPresent] = useState(false);
  const [message, setMessage] = useState("");
  const controller = useRef<AbortController | null>(null);
  const refresh = async () => {
    const loaded = await getEntry(db, entryId);
    setEntry(loaded ?? null);
    setSentences(loaded ? await listSentences(db, entryId) : []);
  };
  useEffect(() => { void refresh(); void hasSecret(db).then(setApiKeyPresent); return () => controller.current?.abort(); }, [db, entryId]);

  const sendEntry = async () => {
    if (!entry || sending) return;
    setSending(true);
    setMessage("");
    const activeEntry = entry.doNotSend ? { ...entry, doNotSend: false, updatedAt: Date.now() } : entry;
    if (entry.doNotSend) await db.entries.put(activeEntry);
    const apiKey = await loadSecret(db);
    const aborter = new AbortController();
    controller.current = aborter;
    try {
      await runEntryTranslation(db, activeEntry, profile, apiKey, aborter.signal, () => void refresh());
      setMessage("Translation complete.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Translation failed.");
    } finally {
      controller.current = null;
      setSending(false);
      await refresh();
      await onStoreChange();
    }
  };

  const addForReview = async (sentence: Sentence) => {
    try {
      await confirmSentence(db, sentence.id);
      setMessage("Checked and added to review.");
      await onStoreChange();
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not add this sentence.");
    }
  };

  if (!entry) return <main class="content-view"><section class="empty-panel"><span class="screen-kicker">ENTRY</span><h1>Entry not found.</h1><a class="button outline" href="#/journal">Open journal</a></section></main>;
  const canSend = profile.provider !== "none" && Boolean(profile.providerModel) && (profile.provider === "ollama" || apiKeyPresent) && (navigator.onLine || profile.provider === "ollama");
  return (
    <main class="content-view result-view">
      <div class="row-topline"><span class="screen-kicker">Entry, {new Date(entry.createdAt).toLocaleDateString()}</span><span class="chip neutral">Stage {entry.stage}, {entry.dialect}</span></div>
      <div class="entry-source"><span class="field-label">Your words</span><p>{entry.source}</p></div>
      <div class="result-heading"><div><span class="screen-kicker">Spanish, {sentences.length} sentence{sentences.length === 1 ? "" : "s"}</span><h1>One line at a time.</h1></div>{sending && <button class="button quiet" type="button" onClick={() => controller.current?.abort()}>Stop</button>}</div>
      {sentences.length === 0 && !sending && (
        <div class="empty-panel"><h2>{entry.doNotSend ? "This entry stays on this device." : "No Spanish sentences yet."}</h2><p>{entry.doNotSend ? "To translate it, explicitly send the saved text to your configured provider." : "Your English entry is saved. Configure a provider, then try again."}</p>{canSend && <button class="button primary" type="button" onClick={() => void sendEntry()}>{entry.doNotSend ? "Send to provider" : "Translate entry"}</button>}</div>
      )}
      <div class="sentence-list">
        {sentences.map((sentence) => {
          const isRevealed = revealed.has(sentence.id);
          return <SentenceCard key={sentence.id} sentence={sentence} index={sentence.idx} revealed={isRevealed} onReveal={() => setRevealed((current) => new Set(current).add(sentence.id))} onAdd={() => void addForReview(sentence)} onTry={() => onNavigate(`/practice/${sentence.id}`)} onWrong={async () => { await markSentenceWrong(db, sentence.id); setMessage("Marked for review on this device."); await refresh(); }} />;
        })}
      </div>
      {sentences.some((sentence) => sentence.errorCode) && !sending && canSend && <button class="button outline retry-button" type="button" onClick={() => void sendEntry()}>Retry failed sentences</button>}
      {message && <p class="field-help" role="status">{message}</p>}
      {sending && <div class="working-panel" aria-live="polite"><div class="progress-line"><span /></div><p>Working sentence by sentence. Stop keeps completed sentences.</p></div>}
    </main>
  );
}

function SentenceCard({ sentence, index, revealed, onReveal, onAdd, onTry, onWrong }: { sentence: Sentence; index: number; revealed: boolean; onReveal: () => void; onAdd: () => void; onTry: () => void; onWrong: () => void }) {
  const [expanded, setExpanded] = useState(false);
  const [copyMessage, setCopyMessage] = useState("");
  const checkNotes = [...sentence.validation.stageViolations, ...sentence.validation.dialectViolations, ...sentence.validation.orthographyNotes];
  const copySpanish = async () => {
    try {
      await navigator.clipboard.writeText(sentence.spanish);
      setCopyMessage("Copied.");
    } catch {
      setCopyMessage("Clipboard permission is unavailable.");
    } finally {
      window.setTimeout(() => setCopyMessage(""), 2500);
    }
  };
  return (
    <article class={`sentence-row${sentence.errorCode ? " has-error" : ""}`}>
      <div class="row-topline"><span class="screen-kicker">Sentence {index + 1}</span><span class={sentence.errorCode || checkNotes.length ? "chip critical" : "chip neutral"}>{sentence.errorCode ? "Not ready" : checkNotes.length ? "Check" : "Model output"}</span></div>
      <p class="sentence-source">{sentence.english}</p>
      {sentence.errorCode ? <div class="sentence-error"><p class="inline-error">Spanish could not be generated for this sentence.</p><span class="field-help">{sentence.errorCode}</span></div> : <>
        <div class={`spanish-line${revealed ? " is-visible" : " is-hidden"}`}>
          <p lang="es">{revealed ? sentence.spanish : "••••••••••••"}</p>
        </div>
        {!revealed && <button class="text-link" type="button" onClick={onReveal}>Reveal Spanish</button>}
        <div class="sentence-english"><span aria-hidden="true">↳</span><p>{sentence.simplified_english}{sentence.dropped_note && <span class="simplified-note"> · {sentence.dropped_note}</span>}</p></div>
        {checkNotes.map((note) => <p class="validator-note" key={note}><strong>Check:</strong> {note}</p>)}
        <div class="row-actions"><button class="button quiet" type="button" onClick={onReveal}>Reveal</button><button class="button quiet" type="button" onClick={() => void copySpanish()}>Copy</button>{sentence.stage >= 1 && <button class="button quiet" type="button" onClick={onTry}>Try it in Spanish first</button>}{sentence.confirmed ? <span class="success-tag">Added to review</span> : <button class="button quiet" type="button" onClick={onAdd}>I checked · add to review</button>}<button class="button quiet" type="button" onClick={onWrong}>Report wrong</button></div>
        {copyMessage && <p class="field-help" role="status">{copyMessage}</p>}
        <button class="expand-button" type="button" aria-expanded={expanded} onClick={() => setExpanded((current) => !current)}>{expanded ? "Hide notes" : "Show notes"}<span aria-hidden="true">{expanded ? "−" : "+"}</span></button>
        {expanded && <div class="sentence-notes">{sentence.gloss.length > 0 && <div><span class="field-label">Gloss</span><div class="gloss-list">{sentence.gloss.map((item, glossIndex) => <span lang="es" key={`${item.es}-${glossIndex}`}><strong>{item.es}</strong><small>{item.en} · {item.pos}</small></span>)}</div></div>}{sentence.register_alternatives.length > 0 && <div><span class="field-label">Alternatives</span>{sentence.register_alternatives.map((item) => <p lang="es" key={`${item.es}-${item.register}`}><strong>{item.es}</strong> <span class="chip tertiary">{item.register}</span> — {item.use_when}{item.region && ` (${item.region})`}</p>)}</div>}{sentence.dialect_notes.map((note) => <p key={note}><span class="chip tertiary">Dialect</span> {note}</p>)}{sentence.vocab.map((item) => <p key={`${item.lemma}-${item.stage}`}><strong lang="es">{item.lemma}</strong>, stage {item.stage}</p>)}{sentence.validation.unverifiedForms.length > 0 && <p class="field-help">Some conjugations in this sentence have not been checked against a verified form list.</p>}</div>}
      </>}
    </article>
  );
}

/** Typed try-it-first (build plan 2.4, 8.5): no shadowing audio, the person types what
 * they think the Spanish is before seeing the answer. Comparison uses the shared
 * diffTokens tokenizer and is explicitly rough, never a pronunciation or grammar score. */
export function PracticeScreen({ db, profile, sentenceId, onNavigate, onStoreChange }: CommonProps & { sentenceId: string }) {
  const [sentence, setSentence] = useState<Sentence | null>(null);
  const [attempt, setAttempt] = useState("");
  const [revealed, setRevealed] = useState(false);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => { void getSentence(db, sentenceId).then((value) => setSentence(value ?? null)); }, [db, sentenceId]);
  const diff = useMemo(() => sentence && revealed ? diffTokens(sentence.spanish, attempt, profile.accentInsensitiveDiff) : [], [sentence, attempt, revealed, profile.accentInsensitiveDiff]);
  const rate = async (rating: 1 | 2 | 3 | 4) => {
    if (!sentence || !attempt.trim() || saving) return;
    setSaving(true);
    try {
      const cards = await confirmSentence(db, sentence.id);
      const card = cards.find((item) => item.kind === "recall") ?? cards[0];
      if (!card) throw new Error("Review card was not created.");
      await reviewCard(db, card, rating, 0);
      await onStoreChange();
      onNavigate("/review");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save this review.");
    } finally {
      setSaving(false);
    }
  };
  if (!sentence) return <main class="content-view"><div class="empty-panel"><h1>Sentence not found.</h1><a class="button outline" href="#/journal">Open journal</a></div></main>;
  return (
    <main class="content-view practice-view">
      <GridPaper />
      <div class="screen-body">
        <div class="row-topline"><span class="screen-kicker">Try it first</span><span class="chip neutral">{sentence.confirmed ? "In review" : "Not saved"}</span></div>
        <section class="practice-prompt"><span class="field-label">Type it in Spanish</span><p>{sentence.simplified_english}</p><textarea class="journal-entry attempt-field" rows={3} value={attempt} onInput={(event) => setAttempt(event.currentTarget.value)} lang="es" autocorrect="off" autocapitalize="off" spellcheck={false} placeholder="Escribe tu respuesta…" /></section>
        {!revealed ? <button class="button outline" type="button" onClick={() => setRevealed(true)}>Show answer</button> : <section class="diff-panel"><span class="field-label">Rough word check, not a score</span><p lang="es">{sentence.spanish}</p><div class="diff-tokens" aria-label="Word comparison">{diff.map((token, index) => <span class={`diff-${token.kind}`} key={`${token.word}-${index}`}>{token.word} </span>)}</div><p class="field-help">Word comparisons are approximate and do not assess grammar or meaning.</p></section>}
        {revealed && attempt.trim() && <div class="review-ratings"><span class="field-label">How did recall feel?</span><div class="rating-grid">{([1, 2, 3, 4] as const).map((rating) => <button class="rating-key" type="button" key={rating} disabled={saving} onClick={() => void rate(rating)}><kbd>{rating}</kbd><strong>{["Again", "Hard", "Good", "Easy"][rating - 1]}</strong></button>)}</div></div>}
        {!sentence.confirmed && <p class="field-help">Choosing a rating confirms that you checked this sentence and adds it to review.</p>}
        {message && <p class="inline-error" role="alert">{message}</p>}
        {sentence.entryId && <button class="button quiet" type="button" onClick={() => onNavigate(`/entry/${sentence.entryId}`)}>Back to entry</button>}
      </div>
    </main>
  );
}

const kindLabel: Record<ReviewCard["kind"], string> = { recall: "Recall", cloze: "Fill the gap" };

function clozeSpanish(spanish: string, gloss: Sentence["gloss"]): { display: string; answer: string } {
  const contentWords = gloss.filter((item) => !["det", "pron", "prep", "conj"].includes(item.pos.toLowerCase()));
  const target = contentWords.length > 0 ? contentWords[Math.floor(contentWords.length / 2)] : gloss[Math.floor(gloss.length / 2)];
  if (!target) return { display: spanish, answer: "" };
  const pattern = new RegExp(`\\b${target.es.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
  if (!pattern.test(spanish)) return { display: spanish, answer: "" };
  return { display: spanish.replace(pattern, "____"), answer: target.es };
}

export function ReviewScreen({ db, profile, onNavigate, onStoreChange }: CommonProps) {
  const [cards, setCards] = useState<ReviewCard[]>([]);
  const [sentence, setSentence] = useState<Sentence | null>(null);
  const [cursor, setCursor] = useState(0);
  const [attempt, setAttempt] = useState("");
  const [revealed, setRevealed] = useState(false);
  const [reviewed, setReviewed] = useState(0);
  const [summary, setSummary] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [finishedCardIds, setFinishedCardIds] = useState<string[]>([]);
  const [startedAt, setStartedAt] = useState(0);
  const attemptRef = useRef<HTMLTextAreaElement>(null);
  const current = cards[cursor];

  const load = async () => {
    const available = await dueCards(db);
    const localDayStart = new Date();
    localDayStart.setHours(0, 0, 0, 0);
    const logs = await db.reviewLogs.where("reviewedAt").aboveOrEqual(localDayStart.getTime()).count();
    const dailyAllowance = Math.max(0, profile.dailyReviewLimit - logs);
    const prior = available.filter((card) => card.reps > 0).slice(0, dailyAllowance);
    const fresh = available.filter((card) => card.reps === 0).slice(0, profile.dailyNewLimit);
    const limited = [...prior, ...fresh].sort((left, right) => left.dueAt - right.dueAt);
    setCards(limited);
    setCursor(0);
    setReviewed(0);
    setFinishedCardIds([]);
    setSummary(false);
  };
  useEffect(() => { void load(); }, [db, profile.dailyReviewLimit, profile.dailyNewLimit]);
  useEffect(() => {
    if (!current) { setSentence(null); return; }
    void getSentence(db, current.sentenceId).then((value) => setSentence(value ?? null));
    setRevealed(false);
    setAttempt("");
    setStartedAt(Date.now());
    attemptRef.current?.focus();
  }, [db, current?.id]);

  const cloze = current && sentence && current.kind === "cloze" ? clozeSpanish(sentence.spanish, sentence.gloss) : null;
  const target = current?.kind === "cloze" ? (cloze?.answer || sentence?.spanish || "") : (sentence?.spanish ?? "");
  const diff = useMemo(() => (revealed && sentence ? diffTokens(target, attempt, profile.accentInsensitiveDiff) : []), [revealed, sentence, target, attempt, profile.accentInsensitiveDiff]);
  const clozeAutoMatch = current?.kind === "cloze" && cloze?.answer ? diffTokens(cloze.answer, attempt, profile.accentInsensitiveDiff).every((token) => token.kind === "match" || token.kind === "accent") && attempt.trim().length > 0 : false;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLTextAreaElement && event.key !== "Enter") return;
      if ((event.code === "Space" || event.key === "Enter") && !revealed && current) {
        event.preventDefault();
        setRevealed(true);
      }
      if (revealed && ["1", "2", "3", "4"].includes(event.key) && !(event.target instanceof HTMLTextAreaElement)) void rate(Number(event.key) as 1 | 2 | 3 | 4);
      if (event.key.toLowerCase() === "u" && !revealed && !(event.target instanceof HTMLTextAreaElement)) void undo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealed, current?.id, attempt]);

  const rate = async (rating: 1 | 2 | 3 | 4) => {
    if (!current || !sentence || !revealed) return;
    try {
      await reviewCard(db, current, rating, Date.now() - startedAt);
      setFinishedCardIds((ids) => [...ids, current.id]);
      setReviewed((count) => count + 1);
      if (cursor + 1 < cards.length) setCursor(cursor + 1);
      else setSummary(true);
      await onStoreChange();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not save this review.");
    }
  };

  const stopHere = () => setSummary(true);
  const undo = async () => {
    const lastId = finishedCardIds.at(-1);
    if (!lastId) return;
    const restored = await undoLastRating(db, lastId);
    if (!restored) return;
    setFinishedCardIds((ids) => ids.slice(0, -1));
    setReviewed((count) => Math.max(0, count - 1));
    setSummary(false);
    setCursor(Math.max(0, cards.findIndex((item) => item.id === lastId)));
    await onStoreChange();
  };

  if (summary) return <main class="content-view"><section class="session-summary"><span class="screen-kicker">Session complete</span><h1>{reviewed} card{reviewed === 1 ? "" : "s"} reviewed.</h1><p>{cards.length - reviewed} due cards were left for later. Review remains available offline.</p><div class="button-row"><button class="button outline" type="button" onClick={() => void undo()} disabled={finishedCardIds.length === 0}>Undo last rating <kbd>U</kbd></button><button class="button primary" type="button" onClick={() => onNavigate("/")}>Finish session</button></div></section></main>;
  if (!current || !sentence) return <main class="content-view"><section class="empty-panel"><div class="screen-kicker">Review</div><h1>Nothing due.</h1><p>New cards appear here after you check a sentence and add it to review.</p><a class="button outline" href="#/journal">Open journal</a></section></main>;
  return (
    <main class="content-view review-view">
      <GridPaper />
      <div class="screen-body">
        <div class="row-topline"><span class="screen-kicker">Card {cursor + 1} of {cards.length}</span><button class="button quiet" type="button" onClick={stopHere}>Stop here</button></div>
        <div class="review-card">
          <span class="field-label">Stage {current.stage}, {current.dialect}, {kindLabel[current.kind]}</span>
          {sentence.promptVersion === "pattern-bank-1" && <p class="validator-note">Experimental pattern; not reviewed by a native speaker.</p>}
          {current.kind === "recall" ? <p class="review-prompt">{sentence.simplified_english}</p> : <p class="review-prompt" lang="es">{cloze?.display ?? sentence.spanish}</p>}
          <label class="field-label" for="review-attempt">Type it in Spanish</label>
          <textarea id="review-attempt" ref={attemptRef} class="journal-entry attempt-field" rows={2} lang="es" autocorrect="off" autocapitalize="off" spellcheck={false} value={attempt} onInput={(event) => setAttempt(event.currentTarget.value)} disabled={revealed} />
          {current.kind === "cloze" && !revealed && attempt.trim() && <p class={clozeAutoMatch ? "success-message" : "field-help"} role="status">{clozeAutoMatch ? "Matches the expected word." : "Keep going, or reveal when ready."}</p>}
          {!revealed ? <button class="button primary" type="button" onClick={() => setRevealed(true)}>Reveal answer <kbd>Space</kbd></button> : <><p class="review-answer" lang="es">{target}</p><div class="diff-tokens" aria-label="Word comparison">{diff.map((token, index) => <span class={`diff-${token.kind}`} key={`${token.word}-${index}`}>{token.word} </span>)}</div><p class="field-help">Word comparisons are approximate and do not assess grammar or meaning. Self-rate below — a near-miss is still your judgment call.</p></>}
        </div>
        {revealed && <div class="review-ratings"><span class="field-label">Rate recall, keys 1–4</span><div class="rating-grid">{([1, 2, 3, 4] as const).map((rating) => <button class="rating-key" type="button" key={rating} onClick={() => void rate(rating)}><kbd>{rating}</kbd><strong>{["Again", "Hard", "Good", "Easy"][rating - 1]}</strong><small>{formatNextInterval(current, rating)}</small></button>)}</div></div>}
        {errorMessage && <p class="inline-error" role="alert">{errorMessage}</p>}
        <p class="field-help">New or unverified sentences never appear here until you confirm them. <kbd>U</kbd> undoes the last rating before you reveal the next card.</p>
      </div>
    </main>
  );
}

function formatNextInterval(card: ReviewCard, rating: 1 | 2 | 3 | 4): string {
  const interval = previewIntervalMs(card, rating);
  const minutes = Math.round(interval / 60_000);
  if (minutes < 60) return minutes <= 1 ? "1 min" : `${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return hours === 1 ? "1 hour" : `${hours} hours`;
  const days = Math.round(hours / 24);
  return days === 1 ? "1 day" : `${days} days`;
}

const UNDO_WINDOW_MS = 8000;

export function JournalScreen({ db, onStoreChange }: CommonProps) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [trashed, setTrashed] = useState<Entry[]>([]);
  const [query, setQuery] = useState("");
  const [showTrash, setShowTrash] = useState(false);
  const [message, setMessage] = useState("");
  const [pendingUndo, setPendingUndo] = useState<{ id: string; source: string; timer: number } | null>(null);
  const pendingRef = useRef(pendingUndo);
  pendingRef.current = pendingUndo;

  const refresh = async () => {
    await purgeDeletedEntries(db, TRASH_RETENTION_MS);
    await purgeStaleCache(db, LLM_CACHE_RETENTION_MS);
    setEntries(await listEntries(db));
    setTrashed(await listTrashedEntries(db));
  };
  useEffect(() => {
    void refresh();
    return () => { if (pendingRef.current) window.clearTimeout(pendingRef.current.timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db]);

  const filtered = entries.filter((entry) => entry.source.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
  const filteredTrash = trashed.filter((entry) => entry.source.toLocaleLowerCase().includes(query.toLocaleLowerCase()));

  const remove = async (entry: Entry) => {
    if (pendingUndo) window.clearTimeout(pendingUndo.timer);
    await deleteEntry(db, entry.id);
    await refresh();
    await onStoreChange();
    const timer = window.setTimeout(() => setPendingUndo((current) => (current?.id === entry.id ? null : current)), UNDO_WINDOW_MS);
    setPendingUndo({ id: entry.id, source: entry.source, timer });
  };
  const undoDelete = async () => {
    if (!pendingUndo) return;
    window.clearTimeout(pendingUndo.timer);
    await restoreEntry(db, pendingUndo.id);
    setPendingUndo(null);
    await refresh();
    await onStoreChange();
  };
  const restore = async (id: string) => {
    await restoreEntry(db, id);
    setMessage("Entry restored.");
    await refresh();
    await onStoreChange();
  };

  return (
    <main class="content-view journal-view">
      <span class="screen-kicker">Journal</span><h1 class="screen-title">Your entries.</h1>
      <div class="journal-tabs" role="tablist"><button role="tab" aria-selected={!showTrash} class={showTrash ? "" : "is-active"} type="button" onClick={() => setShowTrash(false)}>Entries</button><button role="tab" aria-selected={showTrash} class={showTrash ? "is-active" : ""} type="button" onClick={() => setShowTrash(true)}>Trash{trashed.length > 0 ? ` (${trashed.length})` : ""}</button></div>
      <div class="journal-tools"><label class="sr-only" for="journal-search">Search entries</label><input id="journal-search" value={query} onInput={(event) => setQuery(event.currentTarget.value)} placeholder="Search your words" /><span>{(showTrash ? filteredTrash : filtered).length} entr{(showTrash ? filteredTrash : filtered).length === 1 ? "y" : "ies"}</span></div>
      {!showTrash && (filtered.length === 0 ? <section class="empty-panel"><h2>{entries.length === 0 ? "No entries yet." : "No matches."}</h2><p>{entries.length === 0 ? "Write something about today." : "Try a different search."}</p>{entries.length === 0 && <a class="button primary" href="#/">Start an entry</a>}</section> : <div class="journal-list">{filtered.map((entry) => <article class="journal-row" key={entry.id}><a href={`#/entry/${entry.id}`}><div class="journal-row-meta"><span class="screen-kicker">{new Date(entry.createdAt).toLocaleDateString()}, stage {entry.stage}, {entry.dialect}</span><span class={`entry-state status-${entry.status}`}>{entry.status}</span></div><p>{entry.source}</p></a><div class="journal-row-actions"><button class="button quiet" type="button" onClick={() => void remove(entry)}>Delete</button></div></article>)}</div>)}
      {showTrash && (filteredTrash.length === 0 ? <section class="empty-panel"><h2>Trash is empty.</h2><p>Deleted entries stay here for 30 days, then are removed for good.</p></section> : <div class="journal-list">{filteredTrash.map((entry) => <article class="journal-row" key={entry.id}><div><div class="journal-row-meta"><span class="screen-kicker">Deleted {new Date(entry.deletedAt ?? 0).toLocaleDateString()}, expires {new Date((entry.deletedAt ?? 0) + TRASH_RETENTION_MS).toLocaleDateString()}</span></div><p>{entry.source}</p></div><div class="journal-row-actions"><button class="button outline" type="button" onClick={() => void restore(entry.id)}>Restore</button></div></article>)}</div>)}
      {message && <p class="field-help" role="status">{message}</p>}
      {pendingUndo && <div class="toast undo-toast" role="status"><span>Entry deleted.</span><button class="button outline" type="button" onClick={() => void undoDelete()}>Undo</button></div>}
    </main>
  );
}

export function ProgressScreen({ db, profile, onStoreChange }: CommonProps) {
  const [counts, setCounts] = useState({ entries: 0, cards: 0, reviews: 0, due: 0, flagged: 0 });
  const [lapsingCards, setLapsingCards] = useState<{ cardId: string; spanish: string; lapses: number }[]>([]);
  const [addedPatterns, setAddedPatterns] = useState<Set<string>>(() => new Set());
  const [revealedPatterns, setRevealedPatterns] = useState<Set<string>>(() => new Set());
  const [patternError, setPatternError] = useState("");
  const stagePatterns = patterns.filter((pattern) => pattern.stage === profile.stage).slice(0, 3);
  useEffect(() => {
    void Promise.all([listEntries(db), listCards(db), db.reviewLogs.toArray(), db.sentences.toArray()]).then(([entries, cards, logs, sentences]) => {
      setCounts({ entries: entries.length, cards: cards.filter((card) => card.confirmed).length, reviews: logs.length, due: cards.filter((card) => card.confirmed && !card.suspended && card.dueAt <= Date.now()).length, flagged: sentences.filter((sentence) => sentence.flagged).length });
      setLapsingCards(lapsingCardsForProgress(cards, sentences));
    });
  }, [db]);
  useEffect(() => {
    const ids = patterns.filter((pattern) => pattern.stage === profile.stage).slice(0, 3).map((pattern) => pattern.id);
    if (ids.length === 0) {
      setAddedPatterns(new Set());
      return;
    }
    void db.sentences.where("patternId").anyOf(ids).toArray().then((sentences) => {
      setAddedPatterns(new Set(sentences.map((sentence) => sentence.patternId).filter((id): id is string => Boolean(id))));
    });
  }, [db, profile.stage]);
  const addPattern = async (pattern: (typeof patterns)[number]) => {
    setPatternError("");
    try {
      const created = await addPatternToReview(db, profile, pattern);
      setAddedPatterns((ids) => new Set(ids).add(pattern.id));
      if (created) await onStoreChange();
    } catch {
      setPatternError("Could not save this pattern. Check local storage and try again.");
    }
  };
  return (
    <main class="content-view progress-view"><span class="screen-kicker">Progress</span><h1 class="screen-title">Practice, measured simply.</h1>
      <div class="metric-grid"><Metric value={counts.entries} label="Entries" /><Metric value={counts.cards} label="Cards in review" /><Metric value={counts.reviews} label="Reviews saved" /><Metric value={counts.due} label="Due now" /></div>
      {counts.reviews === 0 ? <section class="empty-panel"><h2>Progress starts with one review.</h2><p>Habla counts practice on this device. No streaks, public scores, or account.</p><a class="button outline" href="#/">Start an entry</a></section> : <section class="progress-note"><span class="field-label">Local signal</span><p>{counts.flagged ? `${counts.flagged} sentence${counts.flagged === 1 ? " is" : "s are"} marked for your review.` : "No sentences are currently marked for review."}</p><p class="field-help">Review history stays in your local journal backup.</p>{lapsingCards.length > 0 && <><span class="field-label">Words that keep lapsing</span><ul class="lapse-list">{lapsingCards.map((entry) => <li key={entry.cardId} lang={profile.dialect}>{entry.spanish} <span class="field-help">× {entry.lapses}</span></li>)}</ul></>}</section>}
      <section class="pattern-bank" aria-labelledby="pattern-bank-title"><div class="pattern-bank-heading"><span class="field-label">Stage {profile.stage}, experimental</span><h2 id="pattern-bank-title">Practice a useful line.</h2><p>These short drafts are not reviewed by native speakers. Check each answer before adding it to review.</p></div><div class="pattern-grid">{stagePatterns.map((pattern) => { const isRevealed = revealedPatterns.has(pattern.id); const isAdded = addedPatterns.has(pattern.id); const spanish = pattern.spanishByDialect[profile.dialect] ?? pattern.spanishByDialect["es-419"]; return <article class="pattern-card" key={pattern.id}><span class="screen-kicker">Pattern, stage {pattern.stage}</span><p class="pattern-prompt">{pattern.english}</p><button class="button quiet" type="button" aria-expanded={isRevealed} onClick={() => setRevealedPatterns((ids) => { const next = new Set(ids); if (isRevealed) next.delete(pattern.id); else next.add(pattern.id); return next; })}>{isRevealed ? "Hide answer" : "Reveal answer"}</button>{isRevealed && <p class="pattern-answer" lang={profile.dialect}>{spanish}</p>}<button class="button outline" type="button" disabled={!isRevealed || isAdded} onClick={() => void addPattern(pattern)}>{isAdded ? "Added to review" : "Checked · add to review"}</button></article>; })}</div>{patternError && <p class="inline-error" role="alert">{patternError}</p>}</section>
    </main>
  );
}

function Metric({ value, label }: { value: number; label: string }) {
  return <div class="metric-cell"><span class="metric-value">{String(value).padStart(2, "0")}</span><span class="field-label">{label}</span></div>;
}
