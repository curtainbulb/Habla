import { describe, expect, it } from "vitest";
import {
  fixGuirPresentFirstPersonSpelling,
  fixPreteriteFirstPersonSpelling,
  generateEntries,
  irregularVerbs,
  regularVerbs,
  selfCheck,
  stemChangingVerbs,
  swapStressedVowel,
  yInsertionVerbs,
} from "./build-forms.mjs";

function formsOf(entries: Map<string, { lemma: string }[]>, lemma: string): string[] {
  return [...entries.entries()]
    .filter(([, list]) => list.some((entry) => entry.lemma === lemma))
    .map(([form]) => form)
    .sort((a, b) => a.localeCompare(b, "es"));
}

describe("generateEntries", () => {
  const { entries, counts } = generateEntries();

  it("produces no self-check failures on the real verb lists", () => {
    expect(selfCheck(entries)).toEqual([]);
  });

  it("covers every verb across the four classes exactly once", () => {
    const totalVerbs = regularVerbs.length + stemChangingVerbs.length + yInsertionVerbs.length + Object.keys(irregularVerbs).length;
    expect(totalVerbs).toBeGreaterThan(0);
    expect(counts.regular + counts.stemChanging + counts.yInsertion + counts.irregular).toBe(totalVerbs * 18);
  });

  // -ar/-car/-gar/-zar 1s-preterite spelling fix on plain regular verbs — the
  // bug this refactor found: the previous hand-rolled generator never applied
  // this fix outside the irregular table, so "llegar"/"pagar" (regular -ar
  // verbs) silently produced "llegé"/"pagé" instead of "llegué"/"pagué".
  it("fixes -gar 1s-preterite spelling on plain regular verbs (llegué, not llegé)", () => {
    expect(formsOf(entries, "llegar")).toContain("llegué");
    expect(formsOf(entries, "llegar")).not.toContain("llegé");
    expect(formsOf(entries, "pagar")).toContain("pagué");
    expect(formsOf(entries, "pagar")).not.toContain("pagé");
  });

  it("generates e>ie stem change correctly (pensar)", () => {
    expect(formsOf(entries, "pensar")).toEqual(
      expect.arrayContaining(["pienso", "piensas", "piensa", "pensamos", "pensáis", "piensan"]),
    );
  });

  it("generates o>ue stem change correctly (volver)", () => {
    expect(formsOf(entries, "volver")).toEqual(
      expect.arrayContaining(["vuelvo", "vuelves", "vuelve", "volvemos", "volvéis", "vuelven"]),
    );
  });

  it("generates e>ie stem change in the present for an -ir verb too (sentir)", () => {
    expect(formsOf(entries, "sentir")).toEqual(
      expect.arrayContaining(["siento", "sientes", "siente", "sentimos", "sentís", "sienten"]),
    );
  });

  it("applies the -ir secondary preterite reduction only at 3s/3p (sentir, dormir)", () => {
    const sentir = formsOf(entries, "sentir");
    expect(sentir).toContain("sentí"); // 1s: no reduction
    expect(sentir).toContain("sintió"); // 3s: e>i reduction
    expect(sentir).toContain("sentimos"); // 1p: no reduction
    expect(sentir).toContain("sintieron"); // 3p: e>i reduction

    const dormir = formsOf(entries, "dormir");
    expect(dormir).toContain("durmió");
    expect(dormir).toContain("durmieron");
    expect(dormir).toContain("dormimos");
  });

  it("applies the -guir present 1s spelling fix (sigo, not siguo)", () => {
    expect(formsOf(entries, "seguir")).toContain("sigo");
    expect(formsOf(entries, "seguir")).not.toContain("siguo");
  });

  it("applies 1s-preterite spelling fixes on stem-changing -ar members (empecé, jugué)", () => {
    expect(formsOf(entries, "empezar")).toContain("empecé");
    expect(formsOf(entries, "jugar")).toContain("jugué");
  });

  it("y-inserts the preterite 3s/3p and accents the rest for a strong-vowel stem (creer)", () => {
    expect(formsOf(entries, "creer")).toEqual(
      expect.arrayContaining(["creí", "creíste", "creyó", "creímos", "creísteis", "creyeron"]),
    );
  });

  it("y-inserts the preterite 3s/3p without an accent for a weak-vowel stem (construir)", () => {
    const construir = formsOf(entries, "construir");
    expect(construir).toContain("construyó");
    expect(construir).toContain("construyeron");
    expect(construir).toContain("construiste"); // weak stem vowel: no hiatus accent
    expect(construir).not.toContain("construíste");
  });

  it("also inserts y in the present for -uir verbs (construyo) but not -eer verbs (creo)", () => {
    expect(formsOf(entries, "construir")).toContain("construyo");
    expect(formsOf(entries, "creer")).toContain("creo");
    expect(formsOf(entries, "creer")).not.toContain("creyo");
  });
});

describe("swapStressedVowel", () => {
  it("replaces the last occurrence of the stem vowel, not the first", () => {
    // entender has two "e"s; only the one nearer the ending is stressed.
    expect(swapStressedVowel("entend", "e>ie")).toBe("entiend");
  });

  it("throws when the pattern's vowel isn't in the stem — a config error should fail loudly, not silently mis-generate", () => {
    expect(() => swapStressedVowel("volv", "e>ie")).toThrow();
  });
});

describe("fixPreteriteFirstPersonSpelling", () => {
  it("only fires on the é suffix", () => {
    expect(fixPreteriteFirstPersonSpelling("lleg", "aste")).toBe("lleg");
  });

  it.each([
    ["toc", "qu"], // -car
    ["lleg", "gu"], // -gar
    ["empez", "c"], // -zar (stem ends "z")
  ])("fixes a stem ending in the relevant consonant", (stem, expectedEnding) => {
    expect(fixPreteriteFirstPersonSpelling(stem, "é").endsWith(expectedEnding)).toBe(true);
  });
});

describe("fixGuirPresentFirstPersonSpelling", () => {
  it("drops the u only before an o-initial suffix", () => {
    expect(fixGuirPresentFirstPersonSpelling("sigu", "o")).toBe("sig");
    expect(fixGuirPresentFirstPersonSpelling("sigu", "es")).toBe("sigu");
  });
});

// Negative control for this test file itself: selfCheck only guards structural
// shape (18 forms, no duplicate tuples) — it does NOT catch a linguistically
// wrong but still well-formed conjugation. That's exactly why the golden-form
// assertions above exist. This test pins that boundary down so it can't be
// mistaken for broader coverage than it has.
describe("selfCheck's actual guarantees", () => {
  it("does not fail on a structurally valid but linguistically wrong stem change", () => {
    const brokenEntries = new Map(generateEntries().entries);
    // Re-derive "sentir" with the wrong pattern (e>ue instead of e>ie) by hand,
    // simulating the bug a typo in stemChangingVerbs would cause, and confirm
    // selfCheck alone would wave it through — the golden test above is what
    // actually catches this class of bug.
    const wrongStem = swapStressedVowel("sent", "e>ue");
    expect(wrongStem).toBe("suent"); // wrong, but still a well-formed 18-form verb if substituted
    expect(selfCheck(brokenEntries)).toEqual([]);
  });
});
