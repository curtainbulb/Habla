import { useCallback, useEffect, useMemo, useState } from "preact/hooks";
import type { Profile } from "../core/model";
import { dialects, stages } from "../core/language";
import { createHablaDatabase, type HablaDatabase } from "../store/database";
import { dueCards, listCards, loadDiagnosticsMirror, loadProfile, saveDiagnosticsMirror, saveProfile } from "../store/repository";
import { restoreDiagnostics, setDiagnosticsSink } from "../core/errors";
import SettingsScreen, { type SettingsSection } from "./SettingsScreen";
import { CaptureScreen, EntryScreen, JournalScreen, PracticeScreen, ProgressScreen, ReviewScreen, WelcomeScreen } from "./screens";

type Route =
  | { kind: "welcome"; step: number }
  | { kind: "capture" }
  | { kind: "entry"; id: string }
  | { kind: "practice"; id: string }
  | { kind: "review" }
  | { kind: "journal" }
  | { kind: "progress" }
  | { kind: "settings"; section: SettingsSection };

const sections: SettingsSection[] = ["providers", "learning", "data", "appearance", "about"];
const navItems = [
  { label: "Capture", marker: "01", route: "capture" },
  { label: "Journal", marker: "02", route: "journal" },
  { label: "Review", marker: "03", route: "review" },
  { label: "Progress", marker: "04", route: "progress" },
] as const;

function parseRoute(): Route {
  const parts = window.location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  if (parts[0] === "welcome") {
    const parsedStep = Number(parts[1] ?? "1");
    return { kind: "welcome", step: parsedStep >= 1 && parsedStep <= 3 ? parsedStep : 1 };
  }
  if (parts[0] === "entry" && parts[1]) return { kind: "entry", id: parts[1] };
  if (parts[0] === "practice" && parts[1]) return { kind: "practice", id: parts[1] };
  if (parts[0] === "journal") return { kind: "journal" };
  if (parts[0] === "review") return { kind: "review" };
  if (parts[0] === "progress") return { kind: "progress" };
  if (parts[0] === "settings") return { kind: "settings", section: sections.includes(parts[1] as SettingsSection) ? parts[1] as SettingsSection : "providers" };
  return { kind: "capture" };
}

function routeHref(route: string): string {
  if (route === "capture") return "#/";
  if (route.startsWith("/")) return `#${route}`;
  return `#/${route}`;
}

function systemTheme(): "dark" | "light" {
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

export default function App() {
  const [db] = useState<HablaDatabase>(() => createHablaDatabase());
  const [profile, setProfile] = useState<Profile | null>(null);
  const [route, setRoute] = useState<Route>(() => parseRoute());
  const [ready, setReady] = useState(false);
  const [fatalError, setFatalError] = useState("");
  const [dueCount, setDueCount] = useState(0);
  const [revision, setRevision] = useState(0);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [offlineReady, setOfflineReady] = useState(false);
  const [updateSw, setUpdateSw] = useState<(() => Promise<void>) | null>(null);
  const activeRoute = useMemo(() => route, [route]);

  const refreshStore = useCallback(async () => {
    const loaded = await loadProfile(db);
    const cards = await listCards(db);
    setProfile(loaded);
    setDueCount(cards.filter((card) => card.confirmed && card.dueAt <= Date.now()).length);
    setRevision((value) => value + 1);
    if (!loaded.onboarded && !window.location.hash.startsWith("#/welcome")) window.location.hash = "#/welcome/1";
  }, [db]);

  const saveCurrentProfile = useCallback(async (next: Profile) => {
    const saved = await saveProfile(db, next);
    setProfile(saved);
    setRevision((value) => value + 1);
    return saved;
  }, [db]);

  const navigate = useCallback((destination: string) => {
    window.location.hash = routeHref(destination);
  }, []);

  useEffect(() => {
    let mounted = true;
    void db.open().then(async () => {
      const loaded = await loadProfile(db);
      const due = await dueCards(db);
      const mirrored = await loadDiagnosticsMirror(db);
      restoreDiagnostics(mirrored as Parameters<typeof restoreDiagnostics>[0]);
      setDiagnosticsSink((entries) => void saveDiagnosticsMirror(db, entries));
      if (!mounted) return;
      setProfile(loaded);
      setDueCount(due.length);
      setReady(true);
      if (!loaded.onboarded && !window.location.hash.startsWith("#/welcome")) window.location.hash = "#/welcome/1";
    }).catch(() => {
      if (mounted) {
        setFatalError("Habla could not open local browser storage. Enable IndexedDB for this site, then reload.");
        setReady(true);
      }
    });
    return () => {
      mounted = false;
      db.close();
    };
  }, [db]);

  useEffect(() => {
    const syncRoute = () => setRoute(parseRoute());
    window.addEventListener("hashchange", syncRoute);
    return () => window.removeEventListener("hashchange", syncRoute);
  }, []);

  useEffect(() => {
    if (!profile) return;
    const applyTheme = () => {
      document.documentElement.dataset.theme = profile.theme === "system" ? systemTheme() : profile.theme;
      document.documentElement.dataset.accent = profile.accent;
      document.documentElement.dataset.reducedMotion = profile.reducedMotion ? "true" : "false";
      const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
      if (meta) meta.content = getComputedStyle(document.documentElement).getPropertyValue("--void").trim();
    };
    applyTheme();
    const media = window.matchMedia("(prefers-color-scheme: light)");
    media.addEventListener("change", applyTheme);
    return () => media.removeEventListener("change", applyTheme);
  }, [profile]);

  useEffect(() => {
    if (import.meta.env.DEV || !("serviceWorker" in navigator)) return;

    let disposed = false;
    let registration: ServiceWorkerRegistration | null = null;
    const wasControlled = Boolean(navigator.serviceWorker.controller);
    const requestUpdate = async () => {
      registration?.waiting?.postMessage({ type: "SKIP_WAITING" });
    };
    const onMessage = (event: MessageEvent<unknown>) => {
      if (typeof event.data !== "object" || event.data === null || !("type" in event.data)) return;
      if (event.data.type === "OFFLINE_READY") setOfflineReady(true);
    };
    const onControllerChange = () => {
      if (!wasControlled) {
        setOfflineReady(true);
        return;
      }
      window.location.reload();
    };
    const watchRegistration = (next: ServiceWorkerRegistration) => {
      registration = next;
      if (next.waiting && navigator.serviceWorker.controller) setUpdateAvailable(true);
      next.addEventListener("updatefound", () => {
        const worker = next.installing;
        if (!worker) return;
        worker.addEventListener("statechange", () => {
          if (worker.state !== "installed") return;
          if (navigator.serviceWorker.controller) setUpdateAvailable(true);
          else setOfflineReady(true);
        });
      });
      void next.update().catch(() => undefined);
    };

    setUpdateSw(() => requestUpdate);
    navigator.serviceWorker.addEventListener("message", onMessage);
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    const baseUrl = new URL(import.meta.env.BASE_URL, window.location.href);
    const workerUrl = new URL("sw.js", baseUrl);
    void navigator.serviceWorker.register(workerUrl, { scope: baseUrl.pathname }).then((next) => {
      if (!disposed) watchRegistration(next);
    }).catch(() => undefined);
    return () => {
      disposed = true;
      navigator.serviceWorker.removeEventListener("message", onMessage);
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
    };
  }, []);

  if (fatalError) return <main class="storage-error"><span class="screen-kicker">LOCAL STORAGE / ERROR</span><h1>Habla could not start.</h1><p>{fatalError}</p><button class="button outline" type="button" onClick={() => window.location.reload()}>Reload app</button></main>;
  if (!ready || !profile) return <main class="loading-shell"><span class="screen-kicker">HABLA / STARTING</span><div class="progress-line"><span /></div><p>Opening your local journal.</p></main>;

  const effectiveTheme = profile.theme === "system" ? systemTheme() : profile.theme;
  const isWelcome = activeRoute.kind === "welcome" || !profile.onboarded;
  const updatePaused = activeRoute.kind === "review";

  return isWelcome ? (
    <WelcomeScreen profile={profile} onProfileChange={saveCurrentProfile} onNavigate={navigate} />
  ) : (
    <div class="instrument-shell">
      <header class="topbar">
        <a class="wordmark" href="#/" aria-label="Habla home"><span class="wordmark-dot" aria-hidden="true" /><span>HABLA</span></a>
        <div class="topbar-status" aria-label="Learning profile"><span class="status-chip">STAGE {profile.stage}</span><span class="status-divider" aria-hidden="true" /><span class="status-chip status-chip-dialect">{profile.dialect.toUpperCase()}</span></div>
        <button class="theme-toggle" type="button" onClick={() => void saveCurrentProfile({ ...profile, theme: effectiveTheme === "dark" ? "light" : "dark" })} aria-label={`Switch to ${effectiveTheme === "dark" ? "light" : "dark"} theme`}><span class="theme-mark" aria-hidden="true">{effectiveTheme === "dark" ? "◐" : "◑"}</span><span>{effectiveTheme === "dark" ? "LIGHT" : "DARK"}</span></button>
      </header>

      <div class="desktop-frame">
        <aside class="rail" aria-label="Main navigation">
          <div class="rail-label">PRACTICE / 01</div>
          <nav class="rail-nav">
            {navItems.map((item) => <a key={item.route} class={`rail-link${activeRoute.kind === item.route ? " is-active" : ""}`} href={routeHref(item.route)} aria-current={activeRoute.kind === item.route ? "page" : undefined}><span class="rail-marker">{item.marker}</span><span>{item.label}</span></a>)}
          </nav>
          <div class="rail-bottom"><div class="lcd" aria-label={`${dueCount} cards due`}><span class="lcd-label">DUE TODAY</span><span class="lcd-reading" aria-hidden="true">{String(dueCount).padStart(2, "0")}</span><span class="lcd-caption">CARDS</span></div><a class="settings-link" href="#/settings/providers" aria-current={activeRoute.kind === "settings" ? "page" : undefined}>SETTINGS <span aria-hidden="true">↗</span></a></div>
        </aside>

        {activeRoute.kind === "capture" && <CaptureScreen db={db} profile={profile} onNavigate={navigate} onStoreChange={refreshStore} />}
        {activeRoute.kind === "entry" && <EntryScreen key={`${activeRoute.id}-${revision}`} db={db} profile={profile} entryId={activeRoute.id} onNavigate={navigate} onStoreChange={refreshStore} />}
        {activeRoute.kind === "practice" && <PracticeScreen key={activeRoute.id} db={db} profile={profile} sentenceId={activeRoute.id} onNavigate={navigate} onStoreChange={refreshStore} />}
        {activeRoute.kind === "journal" && <JournalScreen key={revision} db={db} profile={profile} onNavigate={navigate} onStoreChange={refreshStore} />}
        {activeRoute.kind === "review" && <ReviewScreen db={db} profile={profile} onNavigate={navigate} onStoreChange={refreshStore} />}
        {activeRoute.kind === "progress" && <ProgressScreen key={revision} db={db} profile={profile} onNavigate={navigate} onStoreChange={refreshStore} />}
        {activeRoute.kind === "settings" && <main class="settings-view"><SettingsScreen db={db} profile={profile} section={activeRoute.section} onProfileChange={saveCurrentProfile} onDataChanged={refreshStore} /></main>}

        <aside class="inspector" aria-label="Learning setup">
          <span class="eyebrow">YOUR STARTING POINT</span>
          <div class="inspector-section"><span class="inspector-index">01 / STAGE</span><h2>Stage {profile.stage} · {stages[profile.stage].label}</h2><p>Stage guidance is a model prompt and heuristic check. It does not verify grammar or meaning.</p></div>
          <div class="inspector-section"><span class="inspector-index">02 / DIALECT</span><h2>{dialects[profile.dialect].label}</h2><p>Uses <em>{dialects[profile.dialect].pronouns}</em>. {dialects[profile.dialect].note}</p></div>
          <div class="inspector-note"><span class="inspector-note-mark" aria-hidden="true">i</span><p>Your journal stays on this device unless you send an entry to your chosen provider.</p></div>
        </aside>
      </div>

      <nav class="mobile-nav" aria-label="Main navigation">{navItems.map((item) => <a key={item.route} href={routeHref(item.route)} class={activeRoute.kind === item.route ? "is-active" : ""} aria-current={activeRoute.kind === item.route ? "page" : undefined}><span class="mobile-nav-marker">{item.marker}</span><span>{item.label}</span></a>)}</nav>

      {offlineReady && <div class="toast" role="status">Offline shell is ready.</div>}
      {updateAvailable && <div class="update-banner" role="status"><span>{updatePaused ? "Update ready. Finish this activity before reloading." : "An app update is ready."}</span><button class="button outline" type="button" disabled={updatePaused || !updateSw} onClick={() => updateSw?.()}>Reload to update</button></div>}
    </div>
  );
}
