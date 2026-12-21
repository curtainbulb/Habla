import { useEffect, useRef, useState } from "preact/hooks";
import type { Accent, Profile, Theme } from "../core/model";
import type { HablaDatabase } from "../store/database";
import {
  clearSyncCredentials,
  deleteAllData,
  hasSecret,
  loadSecret,
  loadSyncCredentials,
  readTodayUsage,
  recordExport,
  saveSecret,
  saveSyncCredentials,
} from "../store/repository";
import { createBackup, importBackup, serializeBackup } from "../store/backup";
import { listModels } from "../providers/client";
import { readDiagnostics } from "../core/errors";
import type { DialectId, StageId } from "../core/language";
import { dialects, stages } from "../core/language";
import { createAdapterFromCredentials } from "../sync/adapters";
import { syncNow } from "../sync/engine";
import { SyncCredentialsSchema, type SyncCredentials } from "../sync/types";

export type SettingsSection = "providers" | "learning" | "data" | "appearance" | "about";

type Props = {
  db: HablaDatabase;
  profile: Profile;
  section: SettingsSection;
  onProfileChange: (profile: Profile) => Promise<unknown>;
  onDataChanged: () => Promise<void>;
};

const sections: Array<{ id: SettingsSection; label: string }> = [
  { id: "providers", label: "Providers" },
  { id: "learning", label: "Learning" },
  { id: "data", label: "Data" },
  { id: "appearance", label: "Appearance" },
  { id: "about", label: "About" },
];

export default function SettingsScreen({ db, profile, section, onProfileChange, onDataChanged }: Props) {
  const [draft, setDraft] = useState(profile);
  const [saved, setSaved] = useState("");
  const syncedProfile = useRef(profile);
  useEffect(() => {
    // Sync only when the profile object changes externally. The mount run must
    // not overwrite edits made before Preact flushed this deferred effect.
    if (syncedProfile.current !== profile) {
      syncedProfile.current = profile;
      setDraft(profile);
    }
  }, [profile]);

  const save = async (next = draft) => {
    await onProfileChange(next);
    setSaved("Settings saved on this device.");
    window.setTimeout(() => setSaved(""), 3500);
  };

  return (
    <div class="settings-layout">
      <aside class="settings-index" aria-label="Settings sections">
        {sections.map((item) => (
          <a key={item.id} href={`#/settings/${item.id}`} class={section === item.id ? "is-active" : ""} aria-current={section === item.id ? "page" : undefined}>{item.label}</a>
        ))}
      </aside>
      <section class="settings-content" aria-labelledby="settings-title">
        <div class="screen-kicker">Habla settings</div>
        <h1 id="settings-title">{sections.find((item) => item.id === section)?.label ?? "Settings"}</h1>
        {section === "providers" && <ProviderSettings db={db} profile={draft} onChange={setDraft} onSaved={save} />}
        {section === "learning" && <LearningSettings db={db} profile={draft} savedDialect={profile.dialect} onChange={setDraft} onSaved={save} />}
        {section === "data" && <DataSettings db={db} onDataChanged={onDataChanged} />}
        {section === "appearance" && <AppearanceSettings profile={draft} onChange={setDraft} onSaved={save} />}
        {section === "about" && <AboutSettings />}
        {saved && <p class="success-message" role="status">{saved}</p>}
      </section>
    </div>
  );
}

function ProviderSettings({ db, profile, onChange, onSaved }: { db: HablaDatabase; profile: Profile; onChange: (profile: Profile) => void; onSaved: (profile?: Profile) => Promise<void> }) {
  const [keyInput, setKeyInput] = useState("");
  const [keyPresent, setKeyPresent] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const keyInputRef = useRef<HTMLInputElement>(null);
  const [models, setModels] = useState<string[]>([]);
  const [connectionStatus, setConnectionStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [usage, setUsage] = useState({ estimatedUsd: 0, inputTokens: 0, outputTokens: 0, requests: 0 });

  useEffect(() => {
    void Promise.all([hasSecret(db), readTodayUsage(db)]).then(([present, today]) => {
      setKeyPresent(present);
      setUsage(today);
    });
  }, [db]);
  useEffect(() => {
    if (keyInputRef.current) keyInputRef.current.type = showKey ? "text" : "password";
  }, [showKey]);

  const update = (changes: Partial<Profile>) => onChange({ ...profile, ...changes });
  const chooseProvider = (provider: Profile["provider"]) => {
    const baseUrl = provider === "ollama" ? "http://127.0.0.1:11434/v1" : provider === "openai" ? "https://api.openai.com/v1" : "";
    update({ provider, providerBaseUrl: baseUrl, providerModel: "" });
    setModels([]);
  };
  const checkConnection = async () => {
    setBusy(true);
    setConnectionStatus("");
    try {
      const key = keyInput.trim() || await loadSecret(db);
      const result = await listModels({ provider: profile.provider, providerBaseUrl: profile.providerBaseUrl, providerModel: profile.providerModel }, key, AbortSignal.timeout(15_000));
      setModels(result);
      setConnectionStatus(`Connected. ${result.length} model${result.length === 1 ? "" : "s"} listed.`);
    } catch (error) {
      setConnectionStatus(error instanceof Error ? error.message : "Connection failed.");
    } finally {
      setBusy(false);
    }
  };
  const saveKey = async () => {
    await saveSecret(db, keyInput);
    setKeyInput("");
    setKeyPresent(Boolean(keyInput.trim()));
    setConnectionStatus(keyInput.trim() ? "Provider key saved in local browser storage." : "Provider key removed.");
  };
  const currentUsage = usage.estimatedUsd.toFixed(4);

  return (
    <div class="settings-stack">
      <div class="settings-card">
        <label class="field-label" for="provider-kind">Provider</label>
        <select id="provider-kind" value={profile.provider} onChange={(event) => chooseProvider(event.currentTarget.value as Profile["provider"])}>
          <option value="none">Choose later</option>
          <option value="anthropic">Anthropic</option>
          <option value="openai">OpenAI compatible</option>
          <option value="ollama">Ollama on this device</option>
        </select>
        {profile.provider !== "none" && profile.provider !== "anthropic" && (
          <>
            <label class="field-label" for="provider-url">Provider URL</label>
            <input id="provider-url" type="url" value={profile.providerBaseUrl} onInput={(event) => update({ providerBaseUrl: event.currentTarget.value })} placeholder="https://provider.example/v1" autoComplete="url" />
            <p class="field-help">Use HTTPS for remote providers. HTTP is accepted only for localhost.</p>
          </>
        )}
        {profile.provider === "anthropic" && <p class="field-help">The browser sends this key and your entry directly to Anthropic after you choose Translate. Anthropic browser access is disabled for some organizations.</p>}
        {profile.provider === "ollama" && <p class="field-help">Ollama must allow requests from this app origin. No provider key is needed for localhost.</p>}

        {profile.provider !== "none" && profile.provider !== "ollama" && (
          <>
            <label class="field-label" for="provider-key">API key</label>
            <div class="inline-field">
              <input ref={keyInputRef} id="provider-key" type="password" value={keyInput} onInput={(event) => setKeyInput(event.currentTarget.value)} placeholder={keyPresent ? "Saved key present; enter to replace" : "Paste a provider key"} autoComplete="off" spellcheck={false} />
              <button class="button quiet" type="button" onClick={() => setShowKey((shown) => !shown)}>{showKey ? "Hide" : "Show"}</button>
            </div>
            <div class="button-row">
              <button class="button outline" type="button" onClick={() => void saveKey()}>{keyInput.trim() ? "Save key" : "Remove key"}</button>
              <span class="field-help">Saved in IndexedDB as plaintext, never in a URL or backup. Anyone with access to this device or browser profile can read it — remove it on a shared device.</span>
            </div>
          </>
        )}

        {profile.provider !== "none" && (
          <>
            <div class="field-divider" />
            <div class="inline-field">
              <div class="field-grow">
                <label class="field-label" for="provider-model">Model ID</label>
                <input id="provider-model" value={profile.providerModel} onInput={(event) => update({ providerModel: event.currentTarget.value })} placeholder="Choose from provider list or enter an ID" list="provider-models" autoComplete="off" />
                <datalist id="provider-models">{models.map((model) => <option value={model} key={model} />)}</datalist>
              </div>
              <button class="button outline model-button" type="button" disabled={busy} onClick={() => void checkConnection()}>{busy ? "Checking" : "List models"}</button>
            </div>
            <label class="field-label" for="daily-budget">Daily soft limit (USD)</label>
            <input id="daily-budget" type="number" min="0" max="10000" step="0.25" value={profile.dailyBudgetUsd} onInput={(event) => update({ dailyBudgetUsd: Number(event.currentTarget.value) })} />
            <div class="two-columns">
              <div><label class="field-label" for="input-rate">Input USD per 1M tokens</label><input id="input-rate" type="number" min="0" step="0.01" value={profile.inputUsdPerMillion} onInput={(event) => update({ inputUsdPerMillion: Number(event.currentTarget.value) })} /></div>
              <div><label class="field-label" for="output-rate">Output USD per 1M tokens</label><input id="output-rate" type="number" min="0" step="0.01" value={profile.outputUsdPerMillion} onInput={(event) => update({ outputUsdPerMillion: Number(event.currentTarget.value) })} /></div>
            </div>
            <label class="check-row"><input type="checkbox" checked={profile.allowBudgetOverride} onChange={(event) => update({ allowBudgetOverride: event.currentTarget.checked })} /><span>Allow requests above the daily limit</span></label>
            <p class="field-help">Today: ${currentUsage} estimate, {usage.requests} requests, {usage.inputTokens + usage.outputTokens} tokens. Prices are entered by you; missing provider token usage is estimated from text length.</p>
            {connectionStatus && <p class={connectionStatus.startsWith("Connected") || connectionStatus.includes("saved") || connectionStatus.includes("removed") ? "success-message" : "inline-error"} role="status">{connectionStatus}</p>}
          </>
        )}
        <button class="button primary" type="button" onClick={() => void onSaved()} disabled={busy}>Save provider settings</button>
      </div>
      <p class="privacy-note">No analytics or telemetry are sent. Translation requests are not cached by Habla; a local Ollama endpoint can keep text on this device.</p>
    </div>
  );
}

function LearningSettings({ db, profile, savedDialect, onChange, onSaved }: { db: HablaDatabase; profile: Profile; savedDialect: DialectId; onChange: (profile: Profile) => void; onSaved: (profile?: Profile) => Promise<void> }) {
  const [dialectCardCount, setDialectCardCount] = useState<number | null>(null);
  useEffect(() => {
    if (profile.dialect === savedDialect) {
      setDialectCardCount(null);
      return;
    }
    let active = true;
    void db.cards.where("dialect").equals(savedDialect).count().then((count) => { if (active) setDialectCardCount(count); });
    return () => { active = false; };
  }, [db, profile.dialect, savedDialect]);
  return (
    <div class="settings-card settings-stack">
      <label class="field-label" for="learning-stage">Current stage</label>
      <select id="learning-stage" value={profile.stage} onChange={(event) => onChange({ ...profile, stage: Number(event.currentTarget.value) as StageId })}>
        {([0, 1, 2, 3, 4] as StageId[]).map((stage) => <option value={stage} key={stage}>{stage} · {stages[stage].label}</option>)}
      </select>
      <label class="field-label" for="learning-dialect">Target dialect</label>
      <select id="learning-dialect" value={profile.dialect} onChange={(event) => onChange({ ...profile, dialect: event.currentTarget.value as DialectId })}>
        {Object.entries(dialects).map(([id, dialect]) => <option value={id} key={id}>{dialect.label} · {dialect.pronouns}</option>)}
      </select>
      <p class="field-help">Stage and dialect are saved on new entries. Existing cards keep the profile they were created with.{dialectCardCount !== null && ` ${dialectCardCount} existing card${dialectCardCount === 1 ? "" : "s"} will keep the ${dialects[savedDialect].label} tag.`}</p>
      <label class="check-row"><input type="checkbox" checked={profile.practiceModeOnly} onChange={(event) => onChange({ ...profile, practiceModeOnly: event.currentTarget.checked })} /><span>Practice with the pattern bank — no key needed</span></label>
      <p class="field-help">Adding a provider key later does not turn this off. Pattern-bank cards and your own journal both feed the same review queue.</p>
      <label class="check-row"><input type="checkbox" checked={profile.accentInsensitiveDiff} onChange={(event) => onChange({ ...profile, accentInsensitiveDiff: event.currentTarget.checked })} /><span>Treat accent differences as matches in rough checks</span></label>
      <div class="two-columns">
        <div><label class="field-label" for="new-limit">New cards per day</label><input id="new-limit" type="number" min="0" max="100" value={profile.dailyNewLimit} onInput={(event) => onChange({ ...profile, dailyNewLimit: Number(event.currentTarget.value) })} /></div>
        <div><label class="field-label" for="review-limit">Reviews per day</label><input id="review-limit" type="number" min="1" max="500" value={profile.dailyReviewLimit} onInput={(event) => onChange({ ...profile, dailyReviewLimit: Number(event.currentTarget.value) })} /></div>
      </div>
      <button class="button primary" type="button" onClick={() => void onSaved()}>Save learning settings</button>
    </div>
  );
}

function DataSettings({ db, onDataChanged }: { db: HablaDatabase; onDataChanged: () => Promise<void> }) {
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [estimate, setEstimate] = useState<{ usage?: number; quota?: number } | null>(null);
  const [message, setMessage] = useState("");
  const [deleteWord, setDeleteWord] = useState("");
  const [busy, setBusy] = useState(false);
  const refreshStorage = async () => {
    if (navigator.storage?.estimate) setEstimate(await navigator.storage.estimate());
    if (navigator.storage?.persisted) setPersisted(await navigator.storage.persisted());
  };
  useEffect(() => { void refreshStorage(); }, []);
  const exportFile = async () => {
    const backup = await createBackup(db);
    const blob = new Blob([serializeBackup(backup)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `habla-backup-${new Date().toISOString().slice(0, 10)}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    await recordExport(db);
    setMessage(`Exported ${backup.entries.length} entries. Provider keys are excluded.`);
  };
  const importFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setMessage("");
    try {
      const count = await importBackup(db, await file.text());
      setMessage(`Merged ${count} new entr${count === 1 ? "y" : "ies"}. Existing records, provider settings, and keys were kept.`);
      await onDataChanged();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Backup could not be imported.");
    } finally {
      setBusy(false);
    }
  };
  const requestPersistence = async () => {
    if (!navigator.storage?.persist) {
      setMessage("This browser does not provide persistent-storage requests.");
      return;
    }
    setPersisted(await navigator.storage.persist());
    setMessage("Storage persistence request completed.");
  };
  const removeAll = async () => {
    if (deleteWord !== "DELETE") return;
    setBusy(true);
    try {
      await deleteAllData(db);
      setDeleteWord("");
      setMessage("All local entries, cards, settings, caches, and keys were deleted.");
      await onDataChanged();
      await refreshStorage();
    } finally {
      setBusy(false);
    }
  };
  const toMegabytes = (bytes?: number) => typeof bytes === "number" ? `${(bytes / 1_048_576).toFixed(1)} MB` : "Unavailable";
  return (
    <div class="settings-stack">
      <div class="settings-card settings-stack">
        <div class="info-row"><span>Storage used</span><strong>{toMegabytes(estimate?.usage)}</strong></div>
        <div class="info-row"><span>Quota</span><strong>{toMegabytes(estimate?.quota)}</strong></div>
        <div class="info-row"><span>Persistence</span><strong>{persisted === null ? "Unknown" : persisted ? "Granted" : "Not granted"}</strong></div>
        <p class="field-help">Browser storage can be evicted. Export a backup regularly. Imports merge by record ID; conflicting records stop the import without changing local data. Provider settings and keys are never imported.</p>
        <div class="button-row"><button class="button outline" type="button" onClick={() => void requestPersistence()}>Request persistence</button><button class="button outline" type="button" onClick={() => void exportFile()}>Export backup</button></div>
        <label class="field-label" for="backup-file">Import backup</label>
        <input id="backup-file" type="file" accept="application/json,.json" disabled={busy} onChange={(event) => void importFile(event.currentTarget.files?.[0])} />
        {message && <p class="field-help" role="status">{message}</p>}
      </div>
      <SyncSettings db={db} />
      <div class="settings-card danger-zone">
        <div class="field-label">Delete local data</div>
        <p>Remove entries, cards, review history, provider settings, saved key, and model-related metadata from this browser. Export first if you need a copy.</p>
        <label class="field-label" for="delete-word">Type DELETE to continue</label>
        <input id="delete-word" value={deleteWord} onInput={(event) => setDeleteWord(event.currentTarget.value)} autoComplete="off" />
        <button class="button danger" type="button" disabled={deleteWord !== "DELETE" || busy} onClick={() => void removeAll()}>Delete everything</button>
      </div>
    </div>
  );
}

type SyncAdapterKind = SyncCredentials["adapter"];

function emptySupabaseForm() {
  return { projectUrl: "", apiKey: "", table: "", rowId: "" };
}
function emptyGitForm() {
  return { repo: "", path: "", branch: "", token: "" };
}

function SyncSettings({ db }: { db: HablaDatabase }) {
  const [adapterKind, setAdapterKind] = useState<SyncAdapterKind>("supabase");
  const [configured, setConfigured] = useState<SyncAdapterKind | null>(null);
  const [supabaseForm, setSupabaseForm] = useState(emptySupabaseForm());
  const [gitForm, setGitForm] = useState(emptyGitForm());
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [lastResult, setLastResult] = useState<{ pulledChanges: boolean; unresolvedConflicts: number } | null>(null);

  useEffect(() => {
    void loadSyncCredentials(db).then((credentials) => {
      setConfigured(credentials?.adapter ?? null);
      if (credentials) setAdapterKind(credentials.adapter);
    });
  }, [db]);

  const save = async () => {
    const candidate: SyncCredentials =
      adapterKind === "supabase"
        ? { adapter: "supabase", ...supabaseForm }
        : { adapter: "git", repo: gitForm.repo, path: gitForm.path, token: gitForm.token, ...(gitForm.branch.trim() ? { branch: gitForm.branch.trim() } : {}) };
    const result = SyncCredentialsSchema.safeParse(candidate);
    if (!result.success) {
      setIsError(true);
      setMessage(result.error.issues[0]?.message ?? "Those sync settings are not valid.");
      return;
    }
    setBusy(true);
    try {
      await saveSyncCredentials(db, result.data);
      setConfigured(result.data.adapter);
      setSupabaseForm(emptySupabaseForm());
      setGitForm(emptyGitForm());
      setIsError(false);
      setMessage("Sync target saved. Credentials are stored in this browser only, never in a backup file.");
      setLastResult(null);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      await clearSyncCredentials(db);
      setConfigured(null);
      setLastResult(null);
      setIsError(false);
      setMessage("Sync target removed. Local data is unaffected.");
    } finally {
      setBusy(false);
    }
  };

  const runSync = async () => {
    setBusy(true);
    setMessage("");
    setLastResult(null);
    try {
      const credentials = await loadSyncCredentials(db);
      if (!credentials) {
        setIsError(true);
        setMessage("Save a sync target first.");
        return;
      }
      const adapter = createAdapterFromCredentials(credentials);
      const result = await syncNow(db, adapter);
      setIsError(false);
      setLastResult({ pulledChanges: result.pulledChanges, unresolvedConflicts: result.unresolvedConflicts.length });
      setMessage(
        result.pulledChanges
          ? `Synced. Remote changes were merged in.${result.unresolvedConflicts.length > 0 ? ` ${result.unresolvedConflicts.length} record${result.unresolvedConflicts.length === 1 ? "" : "s"} had conflicting edits and kept the local version.` : ""}`
          : "Synced. This was the first sync for this target, so the local copy was pushed as-is.",
      );
    } catch (error) {
      setIsError(true);
      setMessage(error instanceof Error ? error.message : "Sync failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="settings-card settings-stack">
      <div class="field-label">Sync</div>
      <p class="field-help">
        Optional: back up and merge your entries to a remote store you control. Nothing syncs automatically — press
        "Sync now" whenever you want to push and pull changes.
      </p>
      {configured && (
        <p class="info-row">
          <span>Current target</span>
          <strong>{configured === "supabase" ? "Supabase" : "Git repository"}</strong>
        </p>
      )}
      <label class="field-label" for="sync-adapter">
        {configured ? "Replace with" : "Target type"}
      </label>
      <select id="sync-adapter" value={adapterKind} onChange={(event) => setAdapterKind(event.currentTarget.value as SyncAdapterKind)}>
        <option value="supabase">Supabase</option>
        <option value="git">Git repository</option>
      </select>

      {adapterKind === "supabase" && (
        <>
          <label class="field-label" for="supabase-url">Project REST URL</label>
          <input id="supabase-url" type="url" value={supabaseForm.projectUrl} onInput={(event) => setSupabaseForm({ ...supabaseForm, projectUrl: event.currentTarget.value })} placeholder="https://xyzcompany.supabase.co/rest/v1" autoComplete="off" />
          <p class="field-help">Include the /rest/v1 path, not just the project domain.</p>
          <label class="field-label" for="supabase-key">API key</label>
          <input id="supabase-key" type="password" value={supabaseForm.apiKey} onInput={(event) => setSupabaseForm({ ...supabaseForm, apiKey: event.currentTarget.value })} placeholder={configured === "supabase" ? "Saved key present; enter to replace" : "Service or anon key"} autoComplete="off" spellcheck={false} />
          <div class="two-columns">
            <div><label class="field-label" for="supabase-table">Table</label><input id="supabase-table" value={supabaseForm.table} onInput={(event) => setSupabaseForm({ ...supabaseForm, table: event.currentTarget.value })} placeholder="habla_backups" autoComplete="off" /></div>
            <div><label class="field-label" for="supabase-row">Row ID</label><input id="supabase-row" value={supabaseForm.rowId} onInput={(event) => setSupabaseForm({ ...supabaseForm, rowId: event.currentTarget.value })} placeholder="default" autoComplete="off" /></div>
          </div>
        </>
      )}

      {adapterKind === "git" && (
        <>
          <label class="field-label" for="git-repo">Repository (owner/repo)</label>
          <input id="git-repo" value={gitForm.repo} onInput={(event) => setGitForm({ ...gitForm, repo: event.currentTarget.value })} placeholder="yourname/habla-backup" autoComplete="off" />
          <div class="two-columns">
            <div><label class="field-label" for="git-path">File path</label><input id="git-path" value={gitForm.path} onInput={(event) => setGitForm({ ...gitForm, path: event.currentTarget.value })} placeholder="backup.json" autoComplete="off" /></div>
            <div><label class="field-label" for="git-branch">Branch (optional)</label><input id="git-branch" value={gitForm.branch} onInput={(event) => setGitForm({ ...gitForm, branch: event.currentTarget.value })} placeholder="main" autoComplete="off" /></div>
          </div>
          <label class="field-label" for="git-token">Access token</label>
          <input id="git-token" type="password" value={gitForm.token} onInput={(event) => setGitForm({ ...gitForm, token: event.currentTarget.value })} placeholder={configured === "git" ? "Saved token present; enter to replace" : "Token with repo contents access"} autoComplete="off" spellcheck={false} />
        </>
      )}

      <div class="button-row">
        <button class="button outline" type="button" disabled={busy} onClick={() => void save()}>Save sync target</button>
        {configured && <button class="button outline" type="button" disabled={busy} onClick={() => void remove()}>Remove sync target</button>}
        {configured && <button class="button primary" type="button" disabled={busy} onClick={() => void runSync()}>{busy ? "Syncing…" : "Sync now"}</button>}
      </div>
      {message && <p class={isError ? "inline-error" : "success-message"} role="status">{message}</p>}
      {lastResult && lastResult.unresolvedConflicts > 0 && (
        <p class="inline-error" role="status">
          {lastResult.unresolvedConflicts} record{lastResult.unresolvedConflicts === 1 ? "" : "s"} could not be auto-merged and kept the local version.
        </p>
      )}
    </div>
  );
}

function AppearanceSettings({ profile, onChange, onSaved }: { profile: Profile; onChange: (profile: Profile) => void; onSaved: (profile?: Profile) => Promise<void> }) {
  return (
    <div class="settings-card settings-stack">
      <label class="field-label" for="theme-choice">Theme</label>
      <select id="theme-choice" value={profile.theme} onChange={(event) => onChange({ ...profile, theme: event.currentTarget.value as Theme })}>
        <option value="system">System</option><option value="dark">Dark</option><option value="light">Light</option>
      </select>
      <label class="field-label" for="accent-choice">Accent seed</label>
      <select id="accent-choice" value={profile.accent} onChange={(event) => onChange({ ...profile, accent: event.currentTarget.value as Accent })}>
        <option value="amber">Amber</option><option value="cobalt">Cobalt</option><option value="sage">Sage</option><option value="rose">Rose</option>
      </select>
      <label class="check-row"><input type="checkbox" checked={profile.reducedMotion} onChange={(event) => onChange({ ...profile, reducedMotion: event.currentTarget.checked })} /><span>Reduce motion</span></label>
      <button class="button primary" type="button" onClick={() => void onSaved()}>Save appearance</button>
    </div>
  );
}

function AboutSettings() {
  const [copyState, setCopyState] = useState("");
  const copyDiagnostics = async () => {
    const diagnostics = readDiagnostics().map(({ at, code }) => ({ at: new Date(at).toISOString(), code }));
    try {
      await navigator.clipboard.writeText(JSON.stringify({ appVersion: "0.1.0", diagnostics }, null, 2));
      setCopyState("Diagnostic codes copied. No entry text or keys are included.");
    } catch {
      setCopyState("Clipboard permission is unavailable.");
    }
  };
  return (
    <div class="settings-card settings-stack">
      <div class="about-mark">HABLA <span>0.1.0</span></div>
      <p>A local-first Spanish practice journal. No account, analytics, or telemetry.</p>
      <div class="info-row"><span>Code</span><a href="https://opensource.org/license/mit" target="_blank" rel="noreferrer">MIT</a></div>
      <div class="info-row"><span>Fonts</span><span>IBM Plex Sans, IBM Plex Mono, Source Serif 4 (OFL)</span></div>
      <div class="info-row"><span>Language data</span><span>Original heuristics · experimental</span></div>
      <p class="field-help">Language validators are simple warnings, not proof of correctness. A sentence must be checked before it enters review.</p>
      <button class="button outline" type="button" onClick={() => void copyDiagnostics()}>Copy diagnostics</button>
      {copyState && <p class="field-help" role="status">{copyState}</p>}
    </div>
  );
}
