import { describe, expect, it } from "vitest";
import { dialectViolationNotes, diffTokens, orthographyNotes, splitSentences, stageCoverageNotes, unverifiedVerbForms } from "./language";

describe("diffTokens", () => {
  it("marks an exact match", () => {
    const result = diffTokens("Tengo café.", "Tengo café.");
    expect(result.every((token) => token.kind === "match")).toBe(true);
  });

  it("marks a missing word", () => {
    const result = diffTokens("Quiero agua fría.", "Quiero agua.");
    expect(result.some((token) => token.kind === "missing" && token.word === "fría")).toBe(true);
  });

  it("marks an extra word", () => {
    const result = diffTokens("Quiero agua.", "Quiero mucha agua.");
    expect(result.some((token) => token.kind === "extra" && token.word === "mucha")).toBe(true);
  });

  it("distinguishes accent-only differences from exact matches", () => {
    const result = diffTokens("Tengo café.", "Tengo cafe.");
    const target = result.find((token) => token.word.toLowerCase().includes("cafe"));
    expect(target?.kind).toBe("accent");
  });

  it("treats accent differences as matches when accent-insensitive mode is on", () => {
    const result = diffTokens("Tengo café.", "Tengo cafe.", true);
    const target = result.find((token) => token.word.toLowerCase().includes("cafe"));
    expect(target?.kind).toBe("match");
  });

  it("distinguishes sí/si, which carry different meanings (accent matters by default)", () => {
    const result = diffTokens("Sí, quiero.", "Si, quiero.");
    expect(result[0]?.kind).toBe("accent");
  });
});

describe("splitSentences", () => {
  it("splits on terminal punctuation", () => {
    expect(splitSentences("I went home. I ate dinner.")).toEqual(["I went home.", "I ate dinner."]);
  });

  it("does not split on an abbreviation period", () => {
    const result = splitSentences("Dr. Smith is my neighbor.");
    expect(result).toHaveLength(1);
  });

  it("returns an empty array for blank input", () => {
    expect(splitSentences("   ")).toEqual([]);
  });
});

describe("stageCoverageNotes", () => {
  it("flags a sentence that exceeds the stage word budget", () => {
    const longSentence = Array.from({ length: 20 }, () => "palabra").join(" ");
    const notes = stageCoverageNotes(longSentence, 0);
    expect(notes.some((note) => note.includes("Longer than"))).toBe(true);
  });

  it("does not flag a short sentence within budget", () => {
    expect(stageCoverageNotes("Tengo café.", 0)).toEqual([]);
  });

  it("flags subjunctive forms at stage 0, which forbids them", () => {
    const notes = stageCoverageNotes("Espero que tengas tiempo.", 0);
    expect(notes.some((note) => note.includes("Subjunctive"))).toBe(true);
  });

  it("does not flag subjunctive forms at stage 4, which allows them", () => {
    const notes = stageCoverageNotes("Espero que tengas tiempo.", 4);
    expect(notes.some((note) => note.includes("Subjunctive"))).toBe(false);
  });
});

describe("dialectViolationNotes", () => {
  it("flags vosotros outside es-ES", () => {
    const notes = dialectViolationNotes("Vosotros tenéis razón.", "es-419");
    expect(notes.some((note) => note.includes("vosotros"))).toBe(true);
  });

  it("does not flag vosotros in es-ES", () => {
    const notes = dialectViolationNotes("Vosotros tenéis razón.", "es-ES");
    expect(notes.some((note) => note.includes("vosotros"))).toBe(false);
  });

  it("flags Argentine voseo outside es-AR", () => {
    const notes = dialectViolationNotes("Vos tenés razón.", "es-MX");
    expect(notes.some((note) => note.includes("voseo"))).toBe(true);
  });

  it("flags a Spain lexical regionalism used in a Latin American dialect", () => {
    const notes = dialectViolationNotes("Quiero un zumo de naranja.", "es-MX");
    expect(notes.some((note) => note.includes("zumo"))).toBe(true);
  });

  it("does not flag a dialect's own correct lexical form", () => {
    const notes = dialectViolationNotes("Quiero un zumo de naranja.", "es-ES");
    expect(notes.some((note) => note.includes("zumo"))).toBe(false);
  });
});

describe("orthographyNotes", () => {
  it("flags a missing inverted question mark", () => {
    const notes = orthographyNotes("Donde está la estación?");
    expect(notes.some((note) => note.includes("¿"))).toBe(true);
  });

  it("does not flag a correctly punctuated question", () => {
    expect(orthographyNotes("¿Dónde está la estación?")).toEqual([]);
  });

  it("flags a missing inverted exclamation mark", () => {
    const notes = orthographyNotes("Qué bueno!");
    expect(notes.some((note) => note.includes("¡"))).toBe(true);
  });
});

describe("unverifiedVerbForms", () => {
  it("recognizes a seeded regular verb form", () => {
    expect(unverifiedVerbForms("Hablo español.")).not.toContain("hablo");
  });

  it("recognizes a seeded irregular verb form", () => {
    expect(unverifiedVerbForms("Tengo café.")).not.toContain("tengo");
  });

  it("reports a verb-shaped word that is not in the seed set", () => {
    // "madrugaron" (they got up early, from madrugar) is not among the seeded verbs.
    expect(unverifiedVerbForms("Ellos madrugaron mucho.")).toContain("madrugaron");
  });

  it("does not report short common function words", () => {
    expect(unverifiedVerbForms("El la los las de en con por")).toEqual([]);
  });
});
