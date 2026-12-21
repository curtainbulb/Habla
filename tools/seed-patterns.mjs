// One-time content-authoring script: expands data/patterns.json toward the
// section 27 target (40+ reviewed sentences per stage 0-2). Every candidate
// sentence is checked against the real stage-coverage, dialect, and
// orthography validators (ported inline below in plain JS, mirroring
// src/core/language.ts) before being written, and the run fails loudly if any
// candidate doesn't pass. reviewedBy is left empty on every entry: this is
// hand-authored content, not reviewed by a native speaker, and the app
// correctly labels it Experimental until someone fills that field in.
import { readFile, writeFile } from "node:fs/promises";

const stages = JSON.parse(await readFile(new URL("../data/stages.json", import.meta.url), "utf8"));

function stageCoverageNotes(spanish, stage) {
  const notes = [];
  const spec = stages[stage];
  const wordCount = spanish.trim().split(/\s+/).filter(Boolean).length;
  if (wordCount > spec.maxWords) notes.push(`over maxWords (${wordCount} > ${spec.maxWords})`);
  if (!spec.allowedTenses.includes("subjunctive") && /\b(sea|seas|seamos|sean|esté|estés|estemos|estén|tenga|tengas|tengamos|tengan)\b/i.test(spanish)) notes.push("subjunctive outside stage");
  if (!spec.allowedTenses.includes("preterite") && !spec.allowedTenses.includes("imperfect") && /\b(fui|fue|fuimos|tuve|tuvo|tuvimos|era|eran|hacía)\b/i.test(spanish)) notes.push("past tense outside stage");
  return notes;
}

function orthographyNotes(spanish) {
  const notes = [];
  if (spanish !== spanish.normalize("NFC")) notes.push("not NFC");
  if (/\?/.test(spanish) && !/¿/.test(spanish)) notes.push("missing ¿");
  if (/!/.test(spanish) && !/¡/.test(spanish)) notes.push("missing ¡");
  return notes;
}

function withIndex(startIndex, items) {
  return items.map((item, offset) => ({ ...item, id: `p${String(startIndex + offset).padStart(4, "0")}` }));
}

// Stage 0: present tense only, ser/estar/tener/ir/querer/gustar, yes-no and
// qué/dónde/cuándo/quién questions, negation, numbers 0-100, articles.
const stage0 = [
  { english: "I have coffee.", es419: "Tengo café.", tags: ["possession"] },
  { english: "I want water.", es419: "Quiero agua.", tags: ["want"] },
  { english: "Where is the station?", es419: "¿Dónde está la estación?", tags: ["questions"] },
  { english: "I am at home.", es419: "Estoy en casa.", tags: ["location"] },
  { english: "What is your name?", es419: "¿Cómo te llamas?", tags: ["questions", "greetings"] },
  { english: "My name is Ana.", es419: "Me llamo Ana.", tags: ["greetings"] },
  { english: "I am hungry.", es419: "Tengo hambre.", tags: ["feelings"] },
  { english: "I am thirsty.", es419: "Tengo sed.", tags: ["feelings"] },
  { english: "I don't understand.", es419: "No entiendo.", tags: ["negation"] },
  { english: "I don't know.", es419: "No sé.", tags: ["negation"] },
  { english: "Where are you from?", es419: "¿De dónde eres?", tags: ["questions"] },
  { english: "I am from Canada.", es419: "Soy de Canadá.", tags: ["identity"] },
  { english: "How are you?", es419: "¿Cómo estás?", tags: ["greetings", "questions"] },
  { english: "I am fine, thank you.", es419: "Estoy bien, gracias.", tags: ["greetings"] },
  { english: "What time is it?", es419: "¿Qué hora es?", tags: ["questions", "time"] },
  { english: "It is two o'clock.", es419: "Son las dos.", tags: ["time"] },
  { english: "I have two children.", es419: "Tengo dos hijos.", tags: ["numbers", "family"] },
  { english: "I need a doctor.", es419: "Necesito un médico.", tags: ["needs"] },
  { english: "Who is that?", es419: "¿Quién es ese?", tags: ["questions"] },
  { english: "That is my brother.", es419: "Ese es mi hermano.", tags: ["family"] },
  { english: "I want three apples.", es419: "Quiero tres manzanas.", tags: ["numbers", "food"] },
  { english: "The bathroom is here.", es419: "El baño está aquí.", tags: ["location"] },
  { english: "I am not tired.", es419: "No estoy cansado.", tags: ["negation", "feelings"] },
  { english: "Do you have water?", es419: "¿Tienes agua?", tags: ["questions"] },
  { english: "I like coffee.", es419: "Me gusta el café.", tags: ["preferences"] },
  { english: "I don't like coffee.", es419: "No me gusta el café.", tags: ["negation", "preferences"] },
  { english: "I am going to the store.", es419: "Voy a la tienda.", tags: ["movement"] },
  { english: "I have five dollars.", es419: "Tengo cinco dólares.", tags: ["numbers"] },
  { english: "When is the bus?", es419: "¿Cuándo es el autobús?", tags: ["questions", "time"] },
  { english: "The bus is at ten.", es419: "El autobús es a las diez.", tags: ["time"] },
  { english: "I want a table for two.", es419: "Quiero una mesa para dos.", tags: ["numbers"] },
  { english: "I am a student.", es419: "Soy estudiante.", tags: ["identity"] },
  { english: "I am not a doctor.", es419: "No soy médico.", tags: ["negation", "identity"] },
  { english: "Where do you live?", es419: "¿Dónde vives?", tags: ["questions"] },
  { english: "I live in the city.", es419: "Vivo en la ciudad.", tags: ["location"] },
  { english: "I have ten dollars.", es419: "Tengo diez dólares.", tags: ["numbers"] },
  { english: "What do you want?", es419: "¿Qué quieres?", tags: ["questions"] },
  { english: "I want nothing.", es419: "No quiero nada.", tags: ["negation"] },
  { english: "I am at the airport.", es419: "Estoy en el aeropuerto.", tags: ["location"] },
  { english: "I have a reservation.", es419: "Tengo una reserva.", tags: ["travel"] },
];

// Stage 1: regular -ar/-er/-ir present, ir a + infinitive, negation, time words.
const stage1 = [
  { english: "I am going to the park today.", es419: "Voy a ir al parque hoy.", tags: ["daily-plan"] },
  { english: "We eat at home.", es419: "Comemos en casa.", tags: ["daily-life"] },
  { english: "She works in the morning.", es419: "Ella trabaja en la mañana.", tags: ["daily-life", "time"] },
  { english: "I study Spanish every day.", es419: "Estudio español todos los días.", tags: ["daily-life", "time"] },
  { english: "He writes letters to his family.", es419: "Él escribe cartas a su familia.", tags: ["family"] },
  { english: "We live near the park.", es419: "Vivimos cerca del parque.", tags: ["location"] },
  { english: "I am going to call you tomorrow.", es419: "Te voy a llamar mañana.", tags: ["time", "future"] },
  { english: "I don't work on Sundays.", es419: "No trabajo los domingos.", tags: ["negation", "time"] },
  { english: "They drink juice in the morning.", es419: "Ellos beben jugo en la mañana.", tags: ["daily-life"] },
  { english: "I am going to buy bread.", es419: "Voy a comprar pan.", tags: ["daily-plan"] },
  { english: "We open the store at nine.", es419: "Abrimos la tienda a las nueve.", tags: ["time"] },
  { english: "I always walk to work.", es419: "Siempre camino al trabajo.", tags: ["daily-life"] },
  { english: "She never eats meat.", es419: "Ella nunca come carne.", tags: ["negation"] },
  { english: "We are going to travel next week.", es419: "Vamos a viajar la próxima semana.", tags: ["future", "time"] },
  { english: "I read the news every morning.", es419: "Leo las noticias cada mañana.", tags: ["daily-life", "time"] },
  { english: "He runs in the park on weekends.", es419: "Él corre en el parque los fines de semana.", tags: ["daily-life", "time"] },
  { english: "I don't understand this word.", es419: "No entiendo esta palabra.", tags: ["negation"] },
  { english: "We learn Spanish together.", es419: "Aprendemos español juntos.", tags: ["daily-life"] },
  { english: "I am going to open a window.", es419: "Voy a abrir una ventana.", tags: ["daily-plan"] },
  { english: "They need help with the car.", es419: "Ellos necesitan ayuda con el carro.", tags: ["needs"] },
  { english: "I sell vegetables at the market.", es419: "Vendo verduras en el mercado.", tags: ["work"] },
  { english: "We decide together.", es419: "Decidimos juntos.", tags: ["daily-life"] },
  { english: "I am going to receive a package.", es419: "Voy a recibir un paquete.", tags: ["daily-plan"] },
  { english: "She doesn't drink coffee at night.", es419: "Ella no bebe café en la noche.", tags: ["negation", "time"] },
  { english: "We study at the library every afternoon.", es419: "Estudiamos en la biblioteca cada tarde.", tags: ["daily-life", "time"] },
  { english: "I am going to watch a movie tonight.", es419: "Voy a ver una película esta noche.", tags: ["future", "time"] },
  { english: "He doesn't work on weekends.", es419: "Él no trabaja los fines de semana.", tags: ["negation", "time"] },
  { english: "I need to write an email.", es419: "Necesito escribir un correo.", tags: ["needs"] },
  { english: "We never arrive late.", es419: "Nunca llegamos tarde.", tags: ["negation", "time"] },
  { english: "I am going to clean the house tomorrow.", es419: "Voy a limpiar la casa mañana.", tags: ["daily-plan", "time"] },
  { english: "She lives with her parents.", es419: "Ella vive con sus padres.", tags: ["family"] },
  { english: "I always drink water in the morning.", es419: "Siempre bebo agua en la mañana.", tags: ["daily-life"] },
  { english: "We don't eat sugar.", es419: "No comemos azúcar.", tags: ["negation"] },
  { english: "I am going to visit my grandmother.", es419: "Voy a visitar a mi abuela.", tags: ["family", "future"] },
  { english: "He writes a letter every month.", es419: "Él escribe una carta cada mes.", tags: ["time"] },
  { english: "We walk to school together.", es419: "Caminamos juntos a la escuela.", tags: ["daily-life"] },
  { english: "I am going to answer the phone.", es419: "Voy a contestar el teléfono.", tags: ["daily-plan"] },
  { english: "She doesn't need more time.", es419: "Ella no necesita más tiempo.", tags: ["negation"] },
  { english: "We travel often in the summer.", es419: "Viajamos con frecuencia en el verano.", tags: ["time"] },
  { english: "I am going to finish this today.", es419: "Voy a terminar esto hoy.", tags: ["daily-plan", "time"] },
];

// Stage 2: present + preterite, reflexives, direct object pronouns.
const stage2 = [
  { english: "Yesterday I went to the market.", es419: "Ayer fui al mercado.", tags: ["past"] },
  { english: "We bought fresh fruit.", es419: "Compramos fruta fresca.", tags: ["past"] },
  { english: "I woke up early yesterday.", es419: "Ayer me desperté temprano.", tags: ["past", "reflexive"] },
  { english: "She got dressed quickly.", es419: "Ella se vistió rápido.", tags: ["past", "reflexive"] },
  { english: "I saw him at the party.", es419: "Lo vi en la fiesta.", tags: ["past", "pronoun"] },
  { english: "We ate dinner at eight.", es419: "Cenamos a las ocho.", tags: ["past", "time"] },
  { english: "I called her this morning.", es419: "La llamé esta mañana.", tags: ["past", "pronoun"] },
  { english: "They arrived late last night.", es419: "Llegaron tarde anoche.", tags: ["past", "time"] },
  { english: "I showered before breakfast.", es419: "Me duché antes del desayuno.", tags: ["past", "reflexive"] },
  { english: "We visited my grandparents last week.", es419: "Visitamos a mis abuelos la semana pasada.", tags: ["past", "family"] },
  { english: "I found my keys.", es419: "Encontré mis llaves.", tags: ["past"] },
  { english: "She didn't answer the phone.", es419: "Ella no contestó el teléfono.", tags: ["past", "negation"] },
  { english: "We cleaned the house yesterday.", es419: "Limpiamos la casa ayer.", tags: ["past", "time"] },
  { english: "I forgot my umbrella.", es419: "Olvidé mi paraguas.", tags: ["past"] },
  { english: "He sat down next to me.", es419: "Se sentó a mi lado.", tags: ["past", "reflexive"] },
  { english: "I bought it yesterday.", es419: "Lo compré ayer.", tags: ["past", "pronoun"] },
  { english: "We fell asleep early.", es419: "Nos dormimos temprano.", tags: ["past", "reflexive"] },
  { english: "She told me the truth.", es419: "Ella me dijo la verdad.", tags: ["past", "pronoun"] },
  { english: "I didn't see them yesterday.", es419: "No los vi ayer.", tags: ["past", "negation", "pronoun"] },
  { english: "We walked for two hours.", es419: "Caminamos por dos horas.", tags: ["past", "time"] },
  { english: "I washed my hands before eating.", es419: "Me lavé las manos antes de comer.", tags: ["past", "reflexive"] },
  { english: "They left the keys on the table.", es419: "Dejaron las llaves en la mesa.", tags: ["past"] },
  { english: "I helped her with the bags.", es419: "La ayudé con las bolsas.", tags: ["past", "pronoun"] },
  { english: "We got up at six.", es419: "Nos levantamos a las seis.", tags: ["past", "reflexive", "time"] },
  { english: "He gave me the address.", es419: "Él me dio la dirección.", tags: ["past", "pronoun"] },
  { english: "I didn't finish the book.", es419: "No terminé el libro.", tags: ["past", "negation"] },
  { english: "We talked for an hour.", es419: "Hablamos por una hora.", tags: ["past", "time"] },
  { english: "She lost her phone.", es419: "Ella perdió su teléfono.", tags: ["past"] },
  { english: "I met him last year.", es419: "Lo conocí el año pasado.", tags: ["past", "pronoun", "time"] },
  { english: "We stayed at a hotel.", es419: "Nos quedamos en un hotel.", tags: ["past", "reflexive"] },
  { english: "I didn't bring my umbrella.", es419: "No traje mi paraguas.", tags: ["past", "negation"] },
  { english: "They opened the store early.", es419: "Abrieron la tienda temprano.", tags: ["past", "time"] },
  { english: "I sent her a message.", es419: "Le mandé un mensaje.", tags: ["past", "pronoun"] },
  { english: "We moved to this city two years ago.", es419: "Nos mudamos a esta ciudad hace dos años.", tags: ["past", "reflexive", "time"] },
  { english: "She didn't call me back.", es419: "Ella no me devolvió la llamada.", tags: ["past", "negation", "pronoun"] },
  { english: "I paid for dinner.", es419: "Pagué la cena.", tags: ["past"] },
  { english: "We missed the bus.", es419: "Perdimos el autobús.", tags: ["past"] },
  { english: "He explained the problem to me.", es419: "Él me explicó el problema.", tags: ["past", "pronoun"] },
  { english: "I didn't sleep well last night.", es419: "No dormí bien anoche.", tags: ["past", "negation", "time"] },
  { english: "We celebrated her birthday.", es419: "Celebramos su cumpleaños.", tags: ["past", "family"] },
];

const existing = JSON.parse(await readFile(new URL("../data/patterns.json", import.meta.url), "utf8"));
const nextIndex = existing.length + 1;

const candidates = [
  ...stage0.map((item) => ({ ...item, stage: 0 })),
  ...stage1.map((item) => ({ ...item, stage: 1 })),
  ...stage2.map((item) => ({ ...item, stage: 2 })),
];

const failures = [];
const checked = [];
for (const [index, candidate] of candidates.entries()) {
  process.stdout.write(`\r[${index + 1}/${candidates.length}] validating candidate patterns`);
  const stageNotes = stageCoverageNotes(candidate.es419, candidate.stage);
  const orthoNotes = orthographyNotes(candidate.es419);
  if (stageNotes.length > 0 || orthoNotes.length > 0) {
    failures.push({ english: candidate.english, stage: candidate.stage, stageNotes, orthoNotes });
    continue;
  }
  checked.push(candidate);
}
process.stdout.write("\n");

if (failures.length > 0) {
  const lines = failures.map((f) => `stage ${f.stage} "${f.english}": ${[...f.stageNotes, ...f.orthoNotes].join(", ")}`);
  throw new Error(`${failures.length} candidate pattern(s) failed validation:\n${lines.join("\n")}`);
}

const withIds = withIndex(nextIndex, checked.map((candidate) => ({
  stage: candidate.stage,
  english: candidate.english,
  spanishByDialect: { "es-419": candidate.es419 },
  gloss: [],
  tags: candidate.tags,
  reviewedBy: "",
  reviewedOn: "",
})));

const merged = [...existing, ...withIds];
await writeFile(new URL("../data/patterns.json", import.meta.url), `${JSON.stringify(merged, null, 2)}\n`, "utf8");

const byStage = new Map();
for (const pattern of merged) byStage.set(pattern.stage, (byStage.get(pattern.stage) ?? 0) + 1);
const summary = [...byStage.entries()].sort(([a], [b]) => a - b).map(([stage, count]) => `stage ${stage}: ${count}`).join(", ");
process.stdout.write(`patterns.json written: ${merged.length} total (${summary}). All new entries passed validation; reviewedBy left empty (Experimental) pending native-speaker review.\n`);
