import { getDb } from "../db/database";
import type {
  AtlasEvent,
  CreatedBy,
  Fact,
  FactConfidence,
  FactWithNotes,
  NoteKind,
} from "../shared/types";
import { CONFIDENCES } from "../shared/types";
import { requireNote } from "./notes";
import { requirePerson } from "./people";
import {
  assertOneOf,
  cleanText,
  parsePartialDate,
  requireText,
  VALID_CREATED_BY,
} from "./validation";

const VALID_CONFIDENCES = new Set<FactConfidence>(CONFIDENCES);
export interface CreateFactInput {
  person_id: number;
  type: string;
  value: string;
  date?: string | null;
  place?: string | null;
  confidence?: FactConfidence;
  created_by?: CreatedBy;
  note_ids?: number[];
}

export interface ProposeFactInput {
  person_id: number;
  type: string;
  value: string;
  date?: string | null;
  place?: string | null;
  note_id?: number | null;
  note_ids?: number[];
}

export function listFactsForPerson(personId: number): FactWithNotes[] {
  const db = getDb();
  const rawFacts = db
    .query<Fact, [number]>(
      `SELECT * FROM facts WHERE person_id = ? ORDER BY COALESCE(date, '9999'), id DESC`,
    )
    .all(personId);

  if (rawFacts.length === 0) return [];

  const linkedRows = db
    .query<
      { fact_id: number; id: number; title: string | null; kind: NoteKind },
      [number]
    >(
      `SELECT fn.fact_id, n.id, n.title, n.kind
       FROM facts f
       JOIN fact_notes fn ON fn.fact_id = f.id
       JOIN notes n ON n.id = fn.note_id
       WHERE f.person_id = ?
       ORDER BY n.id DESC`,
    )
    .all(personId);

  const notesByFactId = new Map<
    number,
    Array<{ id: number; title: string | null; kind: NoteKind }>
  >();
  for (const { fact_id, id, title, kind } of linkedRows) {
    let list = notesByFactId.get(fact_id);
    if (!list) {
      list = [];
      notesByFactId.set(fact_id, list);
    }
    list.push({ id, title, kind });
  }

  return rawFacts.map((fact) => ({
    ...fact,
    notes: notesByFactId.get(fact.id) ?? [],
  }));
}

export function addFact(input: CreateFactInput): Fact {
  requirePerson(input.person_id);
  const type = requireText(input.type, "Fact type");
  const value = requireText(input.value, "Fact value");
  const confidence = assertOneOf(
    input.confidence ?? "unverified",
    VALID_CONFIDENCES,
    "confidence",
  );
  const createdBy = assertOneOf(
    input.created_by ?? "user",
    VALID_CREATED_BY,
    "created_by",
  );
  const cleanDate = parsePartialDate(input.date, "date");
  const cleanPlace = cleanText(input.place);

  const db = getDb();
  return db.transaction(() => {
    const fact = db
      .query<
        Fact,
        [
          number,
          string,
          string,
          string | null,
          string | null,
          FactConfidence,
          CreatedBy,
        ]
      >(
        `INSERT INTO facts (person_id, type, value, date, place, confidence, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         RETURNING *`,
      )
      .get(
        input.person_id,
        type,
        value,
        cleanDate,
        cleanPlace,
        confidence,
        createdBy,
      );

    if (!fact) throw new Error("Failed to create fact.");

    if (input.note_ids?.length) {
      const linkStmt = db.query(
        `INSERT OR IGNORE INTO fact_notes (fact_id, note_id) VALUES (?, ?)`,
      );
      for (const noteId of input.note_ids) {
        if (Number.isInteger(noteId) && noteId > 0) {
          requireNote(noteId);
          linkStmt.run(fact.id, noteId);
        }
      }
    }

    return fact;
  })();
}

export type UpdateFactInput = Partial<
  Pick<Fact, "type" | "value" | "date" | "place" | "confidence">
>;

export function updateFact(factId: number, input: UpdateFactInput): Fact {
  const db = getDb();
  const existing = db
    .query<Fact, [number]>(`SELECT * FROM facts WHERE id = ?`)
    .get(factId);
  if (!existing) throw new Error(`Fact #${factId} not found.`);

  const next = { ...existing, ...input };
  const updated = db
    .query<
      Fact,
      [string, string, string | null, string | null, FactConfidence, number]
    >(
      `UPDATE facts SET type = ?, value = ?, date = ?, place = ?, confidence = ?
       WHERE id = ? RETURNING *`,
    )
    .get(
      requireText(next.type, "Fact type"),
      requireText(next.value, "Fact value"),
      parsePartialDate(next.date, "date"),
      cleanText(next.place),
      assertOneOf(next.confidence, VALID_CONFIDENCES, "confidence"),
      factId,
    );
  if (!updated) throw new Error(`Failed to update fact #${factId}.`);
  return updated;
}

export function proposeFact(input: ProposeFactInput): Fact {
  const noteIds = new Set(input.note_ids);
  if (input.note_id) noteIds.add(input.note_id);
  return addFact({
    person_id: input.person_id,
    type: input.type,
    value: input.value,
    date: input.date,
    place: input.place,
    confidence: "proposed",
    created_by: "agent",
    note_ids: [...noteIds],
  });
}

export function linkFactToNote(factId: number, noteId: number): void {
  requireNote(noteId);
  const fact = getDb().query(`SELECT 1 FROM facts WHERE id = ?`).get(factId);
  if (!fact) throw new Error(`Fact #${factId} not found.`);
  getDb()
    .query(`INSERT OR IGNORE INTO fact_notes (fact_id, note_id) VALUES (?, ?)`)
    .run(factId, noteId);
}

export function unlinkFactFromNote(factId: number, noteId: number): void {
  getDb()
    .query(`DELETE FROM fact_notes WHERE fact_id = ? AND note_id = ?`)
    .run(factId, noteId);
}

export function deleteFact(factId: number): void {
  getDb().query(`DELETE FROM facts WHERE id = ?`).run(factId);
}

export function atlasEvents() {
  return getDb()
    .query<
      AtlasEvent,
      []
    >(`SELECT f.id, p.slug, trim(p.first_name||' '||coalesce(p.last_name,'')) name,
 f.type, f.date, f.place, f.confidence, a.latitude, a.longitude
 FROM facts f JOIN people p ON p.id=f.person_id
 LEFT JOIN atlas_places a ON a.place=f.place
 WHERE f.confidence NOT IN ('disputed','proposed') AND (f.date IS NOT NULL OR f.place IS NOT NULL)
 ORDER BY f.date IS NULL, rtrim(f.date,'~'),f.id`)
    .all();
}

export function locatePlace(
  place: string,
  latitude: number,
  longitude: number,
) {
  const db = getDb();
  if (!db.query("SELECT 1 FROM facts WHERE place=?").get(place))
    throw new Error("Unknown place");
  db.run(
    "INSERT INTO atlas_places VALUES(?,?,?) ON CONFLICT(place) DO UPDATE SET latitude=excluded.latitude,longitude=excluded.longitude",
    [place, latitude, longitude],
  );
}
