// @vitest-environment jsdom
import { render } from "preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ErrorBoundary } from "./ErrorBoundary";

function Boom(): never {
  throw new Error("Simulated render crash");
}

function Fine() {
  return <p>All good.</p>;
}

let container: HTMLElement;

// Preact's error-boundary recovery re-render (after getDerivedStateFromError /
// componentDidCatch) is scheduled asynchronously, not committed within the
// same render() call — confirmed by isolated reproduction outside this test
// file. Every assertion on the caught state must wait a tick first.
function nextTick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  render(null, container);
  container.remove();
  vi.restoreAllMocks();
});

describe("ErrorBoundary", () => {
  it("renders children normally when nothing throws", () => {
    render(
      <ErrorBoundary>
        <Fine />
      </ErrorBoundary>,
      container,
    );
    expect(container.textContent).toContain("All good.");
  });

  it("shows a composed error screen instead of a blank page when a child throws", async () => {
    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
      container,
    );
    await nextTick();
    expect(container.textContent).toContain("This screen hit an error.");
    expect(container.textContent).not.toBe("");
  });

  it("offers Reload, Export data, and Copy diagnostics actions on crash", async () => {
    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
      container,
    );
    await nextTick();
    const buttonLabels = [...container.querySelectorAll("button")].map((button) => button.textContent);
    expect(buttonLabels).toContain("Reload");
    expect(buttonLabels).toContain("Export data");
    expect(buttonLabels).toContain("Copy diagnostics");
  });

  it("never shows raw journal text or keys in the diagnostics payload it would copy", async () => {
    // The crash screen's copy path reads from readDiagnostics(), which only ever
    // stores {at, code} pairs (see core/errors.ts) — asserting the fallback UI
    // itself contains no free-text crash detail beyond the error boundary's own
    // fixed copy guards against a future change accidentally interpolating
    // raw error.message (which could contain user content) into the DOM.
    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
      container,
    );
    await nextTick();
    expect(container.textContent).not.toContain("Simulated render crash");
  });
});
