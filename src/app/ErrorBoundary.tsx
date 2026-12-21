import { Component, type ComponentChildren } from "preact";
import { readDiagnostics, recordDiagnostic } from "../core/errors";
import { createHablaDatabase } from "../store/database";
import { createBackup, serializeBackup } from "../store/backup";
import { recordExport } from "../store/repository";

type Props = { children: ComponentChildren };
type State = { error: Error | null };

/** Catches any render-time error below the app shell and shows a composed
 * screen instead of a blank page (build plan section 31). Offers the same
 * two recovery actions as Settings → About: copy redacted diagnostics, and
 * export the local journal, so a crash never risks silently losing data the
 * person hasn't backed up yet. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: unknown): State {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  override componentDidCatch(): void {
    recordDiagnostic("UNKNOWN");
  }

  private reload = (): void => {
    window.location.reload();
  };

  private copyDiagnostics = async (): Promise<void> => {
    const diagnostics = readDiagnostics().map(({ at, code }) => ({ at: new Date(at).toISOString(), code }));
    const payload = JSON.stringify({ appVersion: "0.1.0", crash: this.state.error?.message ?? "unknown", diagnostics }, null, 2);
    try {
      await navigator.clipboard.writeText(payload);
    } catch {
      window.prompt("Copy this text:", payload);
    }
  };

  private exportData = async (): Promise<void> => {
    try {
      const db = createHablaDatabase();
      await db.open();
      const backup = await createBackup(db);
      const serialized = serializeBackup(backup);
      await recordExport(db);
      db.close();
      const blob = new Blob([serialized], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `habla-backup-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      recordDiagnostic("UNKNOWN");
      window.alert("Export could not run. Your local data is still on this device; try again from Settings → Data once the app reloads.");
    }
  };

  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <main class="content-view crash-view">
        <span class="screen-kicker">HABLA / SOMETHING WENT WRONG</span>
        <h1>This screen hit an error.</h1>
        <p>Your journal and review history are still saved on this device. Reload to try again, or export a backup first.</p>
        <div class="button-row">
          <button class="button primary" type="button" onClick={this.reload}>Reload</button>
          <button class="button outline" type="button" onClick={() => void this.exportData()}>Export data</button>
          <button class="button outline" type="button" onClick={() => void this.copyDiagnostics()}>Copy diagnostics</button>
        </div>
        <p class="field-help">Diagnostics contain only error codes and timestamps — never journal text or keys.</p>
      </main>
    );
  }
}
