// Import a projected Found bundle into a NEW local database, never an existing tree.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import { getDb } from "../src/db/database";
import {
  addFact,
  addNote,
  addParentChild,
  addPartnership,
  createPerson,
  linkNoteToRelationship,
  setSelf,
} from "../src/domain";
import { parseDateInput } from "../src/shared/dates";

const id = z.string().min(1);
const date = z
  .object({
    raw: z.string(),
    sortYear: z.number().nullish(),
    month: z.number().nullish(),
    day: z.number().nullish(),
    qualifier: z.string(),
  })
  .nullish();
const claim = z.object({
  id,
  epistemic: z.enum([
    "candidate",
    "documented",
    "likely",
    "strongly_supported",
    "verified",
    "disputed",
  ]),
  sourceIds: z.array(id).optional(),
});
const schema = z.object({
  probandId: id.optional(),
  people: z
    .array(
      claim.extend({
        displayName: id,
        givenName: id.optional(),
        surname: id.optional(),
        isLiving: z.boolean(),
        birth: date,
        death: date,
        sex: z.string().optional(),
        nameVariants: z.array(z.string()).optional(),
      }),
    )
    .min(1),
  relationships: z.array(
    claim.extend({
      fromId: id,
      toId: id,
      kind: z.enum(["biological_parent", "partner"]),
    }),
  ),
  places: z.array(
    z.object({
      id,
      canonicalName: id,
      lat: z.number().min(-90).max(90).nullish(),
      lng: z.number().min(-180).max(180).nullish(),
    }),
  ),
  events: z.array(
    claim.extend({
      kind: id,
      personIds: z.array(id).min(1),
      placeId: id.optional(),
      date,
    }),
  ),
  sources: z.array(
    z.object({ id, title: id, citation: z.string(), personIds: z.array(id) }),
  ),
});
function iso(d: z.infer<typeof date>) {
  if (!d?.sortYear || !["about", "exact"].includes(d.qualifier)) return null;
  const value = [d.sortYear, d.month, d.day]
    .filter(Boolean)
    .map((n) => String(n).padStart(2, "0"))
    .join("-");
  return parseDateInput(d.qualifier === "about" ? value + "~" : value);
}
function grade(c: z.infer<typeof claim>) {
  if (c.epistemic === "candidate") return "unverified";
  if (c.epistemic === "verified") return "verified_primary";
  return c.epistemic;
}

const source = process.argv[2];
const destination = process.env.KIN_DATA_DIR;
if (!source || !destination)
  throw new Error("Provide the bundle path and a new KIN_DATA_DIR");
const b = schema.parse(await Bun.file(source).json());
mkdirSync(resolve(destination), { mode: 0o700 });
const db = getDb();
const people = new Map<string, number>();
const protectedIds = new Set(
  b.people.filter((p) => p.isLiving).map((p) => p.id),
);
function person(key: string) {
  const value = people.get(key);
  assert(value, "Missing person");
  return value;
}
const notes = new Map<string, number>();
function references(c: z.infer<typeof claim>) {
  return (c.sourceIds ?? []).map((key) => {
    const value = notes.get(key);
    assert(value, "Missing source");
    return value;
  });
}
const labels = new Map(b.people.map((p) => [p.id, p.displayName]));
const places = new Map(b.places.map((p) => [p.id, p.canonicalName]));
const genders = new Map([
  ["M", "male"],
  ["F", "female"],
]);
function splitName(p: (typeof b.people)[number]) {
  const display = p.displayName.trim().replace(/\s+/g, " ");
  const prefix = p.givenName + " ";
  if (
    p.givenName &&
    p.surname &&
    display.startsWith(prefix) &&
    display.slice(prefix.length).startsWith(p.surname)
  )
    return { first_name: p.givenName, last_name: display.slice(prefix.length) };
  return { first_name: display };
}
function importPeople() {
  for (const p of b.people) {
    assert(!people.has(p.id), "Duplicate person");
    const created = createPerson({
      ...splitName(p),
      external_id: p.id,
      birth_date: p.isLiving ? null : iso(p.birth),
      death_date: p.isLiving ? null : iso(p.death),
      gender: p.isLiving ? null : genders.get(p.sex ?? ""),
    });
    people.set(p.id, created.id);
  }
  if (b.probandId) setSelf(person(b.probandId));
}
function importSources() {
  for (const s of b.sources) {
    assert(
      !notes.has(s.id) && s.personIds.every((key) => !protectedIds.has(key)),
    );
    const note = addNote({
      title: s.title,
      body: s.citation || s.title,
      source: s.id,
      kind: "evidence",
      category: "source",
      status: "processed",
      person_ids: s.personIds.map(person),
    });
    notes.set(s.id, note.id);
  }
}
function importNames() {
  for (const p of b.people) {
    if (p.isLiving) continue;
    addFact({
      person_id: person(p.id),
      type: "name",
      value: p.displayName,
      confidence: grade(p),
      note_ids: references(p),
    });
    for (const value of p.nameVariants ?? [])
      if (value.trim())
        addFact({ person_id: person(p.id), type: "aka", value });
  }
}
function importPlaces() {
  for (const p of b.places) {
    if (p.lat != null && p.lng != null)
      db.run("INSERT OR IGNORE INTO atlas_places VALUES(?,?,?)", [
        p.canonicalName,
        p.lat,
        p.lng,
      ]);
  }
}
function importEvents() {
  for (const e of b.events) {
    if (e.placeId) assert(places.has(e.placeId));
    for (const id of e.personIds) {
      assert(!protectedIds.has(id));
      addFact({
        person_id: person(id),
        type: e.kind,
        value: [e.kind, e.date?.raw, e.id].filter(Boolean).join(" · "),
        date: iso(e.date),
        place: e.placeId ? places.get(e.placeId) : null,
        confidence: grade(e),
        note_ids: references(e),
      });
    }
  }
}
function importRelationships() {
  for (const r of b.relationships) {
    const a = person(r.fromId),
      b = person(r.toId);
    const partners = r.kind === "partner";
    if (partners) addPartnership(a, b, "partner");
    else addParentChild(a, b, "unspecified");
    if (protectedIds.has(r.fromId) || protectedIds.has(r.toId)) continue;
    addFact({
      person_id: b,
      type: partners ? "partner link" : "parent link",
      value: labels.get(r.fromId) + " · " + r.id,
      confidence: grade(r),
      note_ids: references(r),
    });
    for (const note_id of references(r))
      linkNoteToRelationship({
        person_id: b,
        relative_id: a,
        relation: partners ? "partner" : "parent",
        note_id,
        explanation: r.epistemic + " · " + r.id,
      });
  }
}
db.transaction(() => {
  importPeople();
  importSources();
  importNames();
  importPlaces();
  importEvents();
  importRelationships();
  assert(!db.query("PRAGMA foreign_key_check").get());
  const result = db
    .query<{ links: number }, []>(
      "SELECT (SELECT count(*) FROM partnerships)+(SELECT count(*) FROM parent_child) links",
    )
    .get();
  assert.equal(result?.links, b.relationships.length);
}).immediate();
console.log({
  people: people.size,
  protected: protectedIds.size,
  links: b.relationships.length,
  events: b.events.length,
  sources: notes.size,
});
