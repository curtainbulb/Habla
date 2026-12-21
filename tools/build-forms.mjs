// Generates data/forms.json: a form -> {lemma, tense, person, mood}[] index used by
// the conjugation validator (build plan section 8.1). This is a SEED set, not the
// full ~3000-verb target. Anything not in this file is marked "unverified" at
// runtime rather than silently assumed correct — see language.ts.
//
// Verbs are generated from four closed classes rather than hand-typed per verb,
// per HANDOVER-2's recommendation #2 (carried through HANDOVER-3): hand-typing a
// six-form table per verb doesn't scale to ~3000 verbs and each table is an
// independent chance for a copy-paste error. Only verbs with no productive rule
// (true suppletion — "ir"/"voy", "ser"/"fui", etc.) are still hand-typed.
//
//   1. regularVerbs      — closed-form from the -ar/-er/-ir ending tables.
//   2. stemChangingVerbs — one stressed-vowel swap (e>ie, o>ue, e>i, u>ue) applied
//                          to the regular stem in every present-tense person except
//                          nosotros/vosotros (which are never stressed on the stem).
//                          -ir members of this class also get a *second*, reduced
//                          stem change (e>i, o>u) in the preterite 3s/3p only — the
//                          one place -ir stem-changers deviate from a regular
//                          preterite. -ar/-car/-gar/-zar members get the standard
//                          1s-preterite spelling fix (c>qu, g>gu, z>c) so the /k/,
//                          /g/, /s-or-θ/ sound stays the same in front of the "é".
//   3. yInsertionVerbs   — a stem ending in a vowel can't take a bare "ió"/"ieron"
//                          (a written triple-vowel run): the unstressed i becomes
//                          y ("creyó", "construyó"). Whether the *other* forms
//                          (iste/imos/isteis) also need an accent to mark hiatus
//                          depends on whether the stem's final vowel is strong
//                          (a/e/o: creer, leer — hiatus, written accent) or weak
//                          (u: construir — diphthong by spelling convention, no
//                          accent). -uir members additionally insert y in the
//                          present (construyo) outside nosotros/vosotros.
//   4. irregularVerbs    — genuinely suppletive or multiply-irregular verbs left
//                          as full hand-typed tables because no closed rule above
//                          covers them (ser, ir, hacer, decir, poder, querer,
//                          saber, ver, dar, estar, tener, venir, poner, salir,
//                          conocer, traer, oír). Hand-checked against standard
//                          reference conjugation, present/preterite/imperfect only
//                          (the stage specs in data/stages.json do not allow
//                          subjunctive/compound forms below stage 3-4).
//
// Generation is split from I/O/CLI output so tools/build-forms.test.ts can assert
// on specific surface forms without running the whole script or touching disk.
//
// No third-party data is pulled in here, so the CC BY-NC-SA / CC BY-SA licensing
// table in section 8 does not yet apply; revisit it before importing a bulk source.
import { writeFile } from "node:fs/promises";

export const PERSONS = ["1s", "2s", "3s", "1p", "2p", "3p"];
// Indices into PERSONS/endings arrays that are never stressed on the stem
// (nosotros, vosotros) — present-tense stem changes skip these.
const STEM_UNSTRESSED_PERSONS = [3, 4];
const THIRD_PERSONS = [2, 5]; // 3s, 3p — where -ir secondary preterite change and y-insertion land.

export const regularEndings = {
  ar: {
    present: ["o", "as", "a", "amos", "áis", "an"],
    preterite: ["é", "aste", "ó", "amos", "asteis", "aron"],
    imperfect: ["aba", "abas", "aba", "ábamos", "abais", "aban"],
  },
  er: {
    present: ["o", "es", "e", "emos", "éis", "en"],
    preterite: ["í", "iste", "ió", "imos", "isteis", "ieron"],
    imperfect: ["ía", "ías", "ía", "íamos", "íais", "ían"],
  },
  ir: {
    present: ["o", "es", "e", "imos", "ís", "en"],
    preterite: ["í", "iste", "ió", "imos", "isteis", "ieron"],
    imperfect: ["ía", "ías", "ía", "íamos", "íais", "ían"],
  },
};

export const regularVerbs = [
  ["hablar", "ar"], ["caminar", "ar"], ["trabajar", "ar"], ["estudiar", "ar"], ["comprar", "ar"],
  ["tomar", "ar"], ["llegar", "ar"], ["mirar", "ar"], ["llamar", "ar"], ["necesitar", "ar"],
  ["cocinar", "ar"], ["cantar", "ar"], ["bailar", "ar"], ["pagar", "ar"], ["usar", "ar"],
  ["ayudar", "ar"], ["viajar", "ar"], ["escuchar", "ar"], ["terminar", "ar"], ["preparar", "ar"],
  ["gustar", "ar"],
  // -ar additions: fully regular, including -car/-gar/-zar members (the 1s-preterite
  // spelling fix already fires generically for any stem ending in c/g/z, see
  // fixPreteriteFirstPersonSpelling above) — none of these have a present-tense
  // stem change, so they don't belong in stemChangingVerbs.
  ["amar", "ar"], ["bajar", "ar"], ["buscar", "ar"], ["cambiar", "ar"], ["cenar", "ar"],
  ["contestar", "ar"], ["dejar", "ar"], ["desayunar", "ar"], ["descansar", "ar"], ["dibujar", "ar"],
  ["enseñar", "ar"], ["entrar", "ar"], ["esperar", "ar"], ["ganar", "ar"], ["gastar", "ar"],
  ["gritar", "ar"], ["invitar", "ar"], ["lavar", "ar"], ["limpiar", "ar"], ["llevar", "ar"],
  ["mandar", "ar"], ["manejar", "ar"], ["nadar", "ar"], ["olvidar", "ar"], ["pasar", "ar"],
  ["pintar", "ar"], ["practicar", "ar"], ["preguntar", "ar"], ["quitar", "ar"], ["regresar", "ar"],
  ["sacar", "ar"], ["saludar", "ar"], ["tocar", "ar"], ["visitar", "ar"],
  ["comer", "er"], ["beber", "er"], ["aprender", "er"], ["vender", "er"], ["correr", "er"],
  ["deber", "er"], ["meter", "er"], ["temer", "er"], ["romper", "er"], ["toser", "er"],
  // -er additions: fully regular, no stem change, no spelling quirk.
  ["comprender", "er"], ["prometer", "er"], ["esconder", "er"], ["barrer", "er"],
  ["sorprender", "er"], ["responder", "er"], ["depender", "er"], ["suceder", "er"],
  ["proceder", "er"],
  ["vivir", "ir"], ["escribir", "ir"], ["abrir", "ir"], ["decidir", "ir"], ["recibir", "ir"],
  ["subir", "ir"], ["permitir", "ir"], ["insistir", "ir"], ["asistir", "ir"], ["existir", "ir"],
  // -ir additions: fully regular (irregular past participles like "impreso",
  // "descrito" don't matter here — this seed only covers present/preterite/imperfect).
  ["añadir", "ir"], ["compartir", "ir"], ["cumplir", "ir"], ["describir", "ir"],
  ["discutir", "ir"], ["imprimir", "ir"], ["ocurrir", "ir"], ["partir", "ir"],
  ["persistir", "ir"], ["resistir", "ir"], ["sufrir", "ir"], ["unir", "ir"],
];

// e>ie / o>ue / e>i / u>ue: present-tense stem change (all persons but nosotros/vosotros).
// -ir members (ending: "ir") also take a reduced vowel in the preterite 3s/3p —
// secondaryPattern says what that reduction is (always the weak partner of the
// present change: e>ie and e>i both reduce to e>i; o>ue reduces to o>u).
export const stemChangingVerbs = [
  ["pensar", "ar", "e>ie"],
  ["empezar", "ar", "e>ie"], // + 1s-preterite z>c, handled generically below
  ["jugar", "ar", "u>ue"], // + 1s-preterite g>gu, handled generically below
  ["entender", "er", "e>ie"],
  ["perder", "er", "e>ie"],
  ["volver", "er", "o>ue"],
  ["sentir", "ir", "e>ie"],
  ["dormir", "ir", "o>ue"],
  ["pedir", "ir", "e>i"],
  ["seguir", "ir", "e>i"], // + present 1s gu>g before "o", handled generically below
  // -ar additions: e>ie.
  ["cerrar", "ar", "e>ie"],
  ["comenzar", "ar", "e>ie"], // + 1s-preterite z>c, same mechanism as empezar
  ["despertar", "ar", "e>ie"],
  ["sentar", "ar", "e>ie"],
  ["negar", "ar", "e>ie"], // + 1s-preterite g>gu, same mechanism as jugar
  // -ar additions: o>ue.
  ["encontrar", "ar", "o>ue"],
  ["recordar", "ar", "o>ue"],
  ["volar", "ar", "o>ue"],
  ["contar", "ar", "o>ue"],
  ["mostrar", "ar", "o>ue"],
  ["acostar", "ar", "o>ue"],
  ["costar", "ar", "o>ue"],
  ["almorzar", "ar", "o>ue"], // + 1s-preterite z>c, same mechanism as empezar
  ["probar", "ar", "o>ue"],
  ["soñar", "ar", "o>ue"],
  ["sonar", "ar", "o>ue"],
  // -er additions: e>ie (regular preterite — secondary reduction is -ir only).
  ["encender", "er", "e>ie"],
  ["defender", "er", "e>ie"],
  // -er additions: o>ue.
  ["mover", "er", "o>ue"],
  ["doler", "er", "o>ue"],
  // -ir additions: e>ie, with the -ir secondary preterite reduction (3s/3p -> e>i).
  ["mentir", "ir", "e>ie"],
  ["preferir", "ir", "e>ie"],
  ["sugerir", "ir", "e>ie"],
  ["divertir", "ir", "e>ie"],
  ["convertir", "ir", "e>ie"],
  // -ir additions: o>ue, with the -ir secondary preterite reduction (3s/3p -> o>u).
  ["morir", "ir", "o>ue"],
  // -ir additions: e>i (no secondary reduction needed — present and preterite
  // 3s/3p share the same changed vowel).
  ["servir", "ir", "e>i"],
  ["repetir", "ir", "e>i"],
  ["vestir", "ir", "e>i"],
  ["despedir", "ir", "e>i"],
  ["medir", "ir", "e>i"],
  ["conseguir", "ir", "e>i"], // + present 1s gu>g before "o", same mechanism as seguir
];

// Stems ending in a vowel can't carry a bare -ió/-ieron (unstressed i between two
// vowels is spelled y instead). strongFinalVowel (a/e/o, vs. weak u) decides
// whether the *other* preterite persons also need an accent to mark hiatus; see
// the file-header comment. presentInsertY marks the -uir subgroup, which also
// inserts y in the present tense outside nosotros/vosotros.
export const yInsertionVerbs = [
  ["creer", "er", { strongFinalVowel: true, presentInsertY: false }],
  ["leer", "er", { strongFinalVowel: true, presentInsertY: false }],
  ["poseer", "er", { strongFinalVowel: true, presentInsertY: false }],
  ["construir", "ir", { strongFinalVowel: false, presentInsertY: true }],
  // -uir additions: weak final vowel (u) -> present y-insertion too, no accent
  // on the other preterite persons (see the file-header comment).
  ["destruir", "ir", { strongFinalVowel: false, presentInsertY: true }],
  ["incluir", "ir", { strongFinalVowel: false, presentInsertY: true }],
  ["huir", "ir", { strongFinalVowel: false, presentInsertY: true }],
  ["concluir", "ir", { strongFinalVowel: false, presentInsertY: true }],
  ["contribuir", "ir", { strongFinalVowel: false, presentInsertY: true }],
  ["distribuir", "ir", { strongFinalVowel: false, presentInsertY: true }],
  ["influir", "ir", { strongFinalVowel: false, presentInsertY: true }],
];

// Hand-checked against standard reference conjugation (present, preterite, imperfect only).
// Kept as full tables because each of these is irregular in a way that isn't shared
// productively with any other verb in this seed (true suppletion, or an irregularity
// specific to one verb) — see the file-header comment for why this list, and not a
// fifth rule class, is the right shape for them.
export const irregularVerbs = {
  ser: {
    present: ["soy", "eres", "es", "somos", "sois", "son"],
    preterite: ["fui", "fuiste", "fue", "fuimos", "fuisteis", "fueron"],
    imperfect: ["era", "eras", "era", "éramos", "erais", "eran"],
  },
  estar: {
    present: ["estoy", "estás", "está", "estamos", "estáis", "están"],
    preterite: ["estuve", "estuviste", "estuvo", "estuvimos", "estuvisteis", "estuvieron"],
    imperfect: ["estaba", "estabas", "estaba", "estábamos", "estabais", "estaban"],
  },
  tener: {
    present: ["tengo", "tienes", "tiene", "tenemos", "tenéis", "tienen"],
    preterite: ["tuve", "tuviste", "tuvo", "tuvimos", "tuvisteis", "tuvieron"],
    imperfect: ["tenía", "tenías", "tenía", "teníamos", "teníais", "tenían"],
  },
  ir: {
    present: ["voy", "vas", "va", "vamos", "vais", "van"],
    preterite: ["fui", "fuiste", "fue", "fuimos", "fuisteis", "fueron"],
    imperfect: ["iba", "ibas", "iba", "íbamos", "ibais", "iban"],
  },
  hacer: {
    present: ["hago", "haces", "hace", "hacemos", "hacéis", "hacen"],
    preterite: ["hice", "hiciste", "hizo", "hicimos", "hicisteis", "hicieron"],
    imperfect: ["hacía", "hacías", "hacía", "hacíamos", "hacíais", "hacían"],
  },
  decir: {
    present: ["digo", "dices", "dice", "decimos", "decís", "dicen"],
    preterite: ["dije", "dijiste", "dijo", "dijimos", "dijisteis", "dijeron"],
    imperfect: ["decía", "decías", "decía", "decíamos", "decíais", "decían"],
  },
  poder: {
    present: ["puedo", "puedes", "puede", "podemos", "podéis", "pueden"],
    preterite: ["pude", "pudiste", "pudo", "pudimos", "pudisteis", "pudieron"],
    imperfect: ["podía", "podías", "podía", "podíamos", "podíais", "podían"],
  },
  querer: {
    present: ["quiero", "quieres", "quiere", "queremos", "queréis", "quieren"],
    preterite: ["quise", "quisiste", "quiso", "quisimos", "quisisteis", "quisieron"],
    imperfect: ["quería", "querías", "quería", "queríamos", "queríais", "querían"],
  },
  saber: {
    present: ["sé", "sabes", "sabe", "sabemos", "sabéis", "saben"],
    preterite: ["supe", "supiste", "supo", "supimos", "supisteis", "supieron"],
    imperfect: ["sabía", "sabías", "sabía", "sabíamos", "sabíais", "sabían"],
  },
  ver: {
    present: ["veo", "ves", "ve", "vemos", "veis", "ven"],
    preterite: ["vi", "viste", "vio", "vimos", "visteis", "vieron"],
    imperfect: ["veía", "veías", "veía", "veíamos", "veíais", "veían"],
  },
  dar: {
    present: ["doy", "das", "da", "damos", "dais", "dan"],
    preterite: ["di", "diste", "dio", "dimos", "disteis", "dieron"],
    imperfect: ["daba", "dabas", "daba", "dábamos", "dabais", "daban"],
  },
  venir: {
    present: ["vengo", "vienes", "viene", "venimos", "venís", "vienen"],
    preterite: ["vine", "viniste", "vino", "vinimos", "vinisteis", "vinieron"],
    imperfect: ["venía", "venías", "venía", "veníamos", "veníais", "venían"],
  },
  poner: {
    present: ["pongo", "pones", "pone", "ponemos", "ponéis", "ponen"],
    preterite: ["puse", "pusiste", "puso", "pusimos", "pusisteis", "pusieron"],
    imperfect: ["ponía", "ponías", "ponía", "poníamos", "poníais", "ponían"],
  },
  salir: {
    present: ["salgo", "sales", "sale", "salimos", "salís", "salen"],
    preterite: ["salí", "saliste", "salió", "salimos", "salisteis", "salieron"],
    imperfect: ["salía", "salías", "salía", "salíamos", "salíais", "salían"],
  },
  conocer: {
    present: ["conozco", "conoces", "conoce", "conocemos", "conocéis", "conocen"],
    preterite: ["conocí", "conociste", "conoció", "conocimos", "conocisteis", "conocieron"],
    imperfect: ["conocía", "conocías", "conocía", "conocíamos", "conocíais", "conocían"],
  },
  traer: {
    present: ["traigo", "traes", "trae", "traemos", "traéis", "traen"],
    preterite: ["traje", "trajiste", "trajo", "trajimos", "trajisteis", "trajeron"],
    imperfect: ["traía", "traías", "traía", "traíamos", "traíais", "traían"],
  },
  oír: {
    present: ["oigo", "oyes", "oye", "oímos", "oís", "oyen"],
    preterite: ["oí", "oíste", "oyó", "oímos", "oísteis", "oyeron"],
    imperfect: ["oía", "oías", "oía", "oíamos", "oíais", "oían"],
  },
};

// Swap the stem's stressed vowel: the LAST occurrence of `from` in the stem, since
// stress in these forms always falls on the stem's final syllable (see the
// per-class comments above for a worked example of why "last", not "first").
export function swapStressedVowel(stem, pattern) {
  const [from, to] = pattern.split(">");
  const index = stem.lastIndexOf(from);
  if (index === -1) throw new Error(`stem change "${pattern}" has no "${from}" in stem "${stem}"`);
  return stem.slice(0, index) + to + stem.slice(index + from.length);
}

// 1s-preterite spelling fix so the consonant's sound doesn't change in front of
// "é" (-car: toqué, -gar: jugué, -zar: empecé). Only ever fires on the "é" suffix
// (-ar verbs' 1s preterite) because that's the only preterite ending starting
// with a front vowel on a stem that could end in c/g/z.
export function fixPreteriteFirstPersonSpelling(stem, suffix) {
  if (!suffix.startsWith("é")) return stem;
  if (stem.endsWith("c")) return `${stem.slice(0, -1)}qu`;
  if (stem.endsWith("g")) return `${stem}u`;
  if (stem.endsWith("z")) return `${stem.slice(0, -1)}c`;
  return stem;
}

// -guir present 1s: "gu" + "o" would be read as a new diphthong ("guo"), so the u
// is dropped to keep the single /g/ sound (sigo, not siguo).
export function fixGuirPresentFirstPersonSpelling(stem, suffix) {
  if (suffix.startsWith("o") && stem.endsWith("gu")) return stem.slice(0, -1);
  return stem;
}

function addForm(entries, form, lemma, tense, personIndex, mood) {
  const key = form.toLocaleLowerCase("es");
  const list = entries.get(key) ?? [];
  list.push({ lemma, tense, person: PERSONS[personIndex], mood });
  entries.set(key, list);
}

/**
 * Generates every surface form for all four verb classes into a single
 * `form -> entry[]` map, with no console or filesystem I/O — the pure core the
 * CLI below wraps with progress output and the self-check/write, and that
 * tools/build-forms.test.ts imports directly to assert on specific forms.
 */
export function generateEntries() {
  const entries = new Map();
  const counts = { regular: 0, stemChanging: 0, yInsertion: 0, irregular: 0 };

  for (const [infinitive, ending] of regularVerbs) {
    const stem = infinitive.slice(0, -2);
    for (const [tense, endings] of Object.entries(regularEndings[ending])) {
      endings.forEach((suffix, personIndex) => {
        const adjustedStem = tense === "preterite" ? fixPreteriteFirstPersonSpelling(stem, suffix) : stem;
        addForm(entries, adjustedStem + suffix, infinitive, tense, personIndex, "indicative");
        counts.regular += 1;
      });
    }
  }

  for (const [infinitive, ending, pattern] of stemChangingVerbs) {
    const stem = infinitive.slice(0, -2);
    const changedStem = swapStressedVowel(stem, pattern);
    // Present: stem-changed except nosotros/vosotros.
    regularEndings[ending].present.forEach((suffix, personIndex) => {
      let presentStem = STEM_UNSTRESSED_PERSONS.includes(personIndex) ? stem : changedStem;
      if (ending === "ir" && pattern === "e>i") presentStem = fixGuirPresentFirstPersonSpelling(presentStem, suffix);
      addForm(entries, presentStem + suffix, infinitive, "present", personIndex, "indicative");
      counts.stemChanging += 1;
    });
    // Preterite: regular, except -ir members reduce the stem vowel at 3s/3p.
    const secondaryPattern = pattern === "o>ue" ? "o>u" : "e>i";
    const reducedStem = ending === "ir" ? swapStressedVowel(stem, secondaryPattern) : stem;
    regularEndings[ending].preterite.forEach((suffix, personIndex) => {
      const preteriteStem = THIRD_PERSONS.includes(personIndex) ? reducedStem : fixPreteriteFirstPersonSpelling(stem, suffix);
      addForm(entries, preteriteStem + suffix, infinitive, "preterite", personIndex, "indicative");
      counts.stemChanging += 1;
    });
    // Imperfect: always fully regular for this class (stress never falls on a
    // changeable stem vowel in the imperfect).
    regularEndings[ending].imperfect.forEach((suffix, personIndex) => {
      addForm(entries, stem + suffix, infinitive, "imperfect", personIndex, "indicative");
      counts.stemChanging += 1;
    });
  }

  for (const [infinitive, ending, rule] of yInsertionVerbs) {
    const stem = infinitive.slice(0, -2);
    regularEndings[ending].present.forEach((suffix, personIndex) => {
      const presentStem = rule.presentInsertY && !STEM_UNSTRESSED_PERSONS.includes(personIndex) ? `${stem}y` : stem;
      addForm(entries, presentStem + suffix, infinitive, "present", personIndex, "indicative");
      counts.yInsertion += 1;
    });
    // 3s/3p "ió"/"ieron" become "yó"/"yeron"; the other persons' endings need a
    // written accent to mark hiatus only when the stem's final vowel is strong
    // (a/e/o) — see the file-header comment.
    const preteriteEndings = rule.strongFinalVowel
      ? ["í", "íste", "yó", "ímos", "ísteis", "yeron"]
      : ["í", "iste", "yó", "imos", "isteis", "yeron"];
    preteriteEndings.forEach((suffix, personIndex) => {
      addForm(entries, stem + suffix, infinitive, "preterite", personIndex, "indicative");
      counts.yInsertion += 1;
    });
    regularEndings[ending].imperfect.forEach((suffix, personIndex) => {
      addForm(entries, stem + suffix, infinitive, "imperfect", personIndex, "indicative");
      counts.yInsertion += 1;
    });
  }

  for (const [infinitive, tenses] of Object.entries(irregularVerbs)) {
    for (const [tense, forms] of Object.entries(tenses)) {
      forms.forEach((form, personIndex) => {
        addForm(entries, form, infinitive, tense, personIndex, "indicative");
        counts.irregular += 1;
      });
    }
  }

  return { entries, counts };
}

/**
 * Self-check: every verb must produce 18 forms (6 persons x 3 tenses: present,
 * preterite, imperfect) and no verb may contain the same {lemma, tense, person}
 * tuple twice — a duplicate there means a copy-paste error (hand-typed verbs) or
 * a rule bug (generated verbs) silently overwrote one surface form's entry with
 * another's via the append-only addForm/entries.get logic above.
 */
export function selfCheck(entries) {
  const formsPerVerb = new Map();
  for (const [key, list] of entries.entries()) {
    for (const { lemma, tense, person } of list) {
      const verbForms = formsPerVerb.get(lemma) ?? [];
      verbForms.push({ key, tense, person });
      formsPerVerb.set(lemma, verbForms);
    }
  }

  const failures = [];
  for (const [lemma, forms] of formsPerVerb.entries()) {
    const seen = new Set();
    for (const { tense, person } of forms) {
      const tuple = `${tense}:${person}`;
      if (seen.has(tuple)) failures.push(`${lemma}: duplicate {tense: ${tense}, person: ${person}} tuple`);
      seen.add(tuple);
    }
    if (forms.length < 18) failures.push(`${lemma}: only ${forms.length} forms generated, expected 18 (6 persons x 3 tenses)`);
  }
  return failures;
}

async function main() {
  process.stdout.write(`generating ${regularVerbs.length} regular, ${stemChangingVerbs.length} stem-changing, ${yInsertionVerbs.length} y-insertion, ${Object.keys(irregularVerbs).length} irregular verbs\n`);
  const { entries, counts } = generateEntries();
  const selfCheckFailures = selfCheck(entries);
  const totalVerbs = regularVerbs.length + stemChangingVerbs.length + yInsertionVerbs.length + Object.keys(irregularVerbs).length;

  if (selfCheckFailures.length > 0) {
    process.stderr.write(`build-forms self-check failed, refusing to write data/forms.json:\n${selfCheckFailures.map((failure) => `- ${failure}`).join("\n")}\n`);
    process.exitCode = 1;
    return;
  }

  const output = Object.fromEntries([...entries.entries()].sort(([a], [b]) => a.localeCompare(b, "es")));
  await writeFile(new URL("../data/forms.json", import.meta.url), `${JSON.stringify(output, null, 2)}\n`, "utf8");
  process.stdout.write(`forms.json written: ${Object.keys(output).length} unique forms (${counts.regular} regular + ${counts.stemChanging} stem-changing + ${counts.yInsertion} y-insertion + ${counts.irregular} irregular), covering ${totalVerbs} of an eventual ~3000 verbs. Self-check passed: no duplicate tuples, every verb produced 18 forms. This is a seed set — most Spanish verb forms will still be reported "unverified".\n`);
}

// Only run the CLI (and its file write) when this file is executed directly,
// not when tools/build-forms.test.ts imports it for the pure functions above.
if (import.meta.url === `file://${process.argv[1]}`) {
  await main();
}
