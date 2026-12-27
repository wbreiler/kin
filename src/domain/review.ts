import { getDb } from "../db/database";
import type { Fact, Note, Page, PendingReviewItem } from "../shared/types";
import { GRADES, type Grade } from "../shared/types";
import { addNote } from "./notes";
import { requirePerson, updatePerson } from "./people";
import { cleanText } from "./validation";

type PendingFact = Omit<PendingReviewItem, "notes">;
type LinkedNote = PendingReviewItem["notes"][number] & { fact_id: number };

export function getPendingReview(
  { limit, offset } = { limit: -1, offset: 0 }, // SQLite: -1 is no limit
): PendingReviewItem[] {
  const db = getDb();
  const facts = db
    .query<PendingFact, [number, number]>(
      `SELECT f.id AS fact_id, f.person_id, p.slug AS person_slug,
              TRIM(p.first_name || ' ' || COALESCE(p.last_name, '')) AS person_name,
              p.birth_date, p.death_date,
              f.type, f.value, f.date, f.place, f.confidence, f.created_by
       FROM facts f
       JOIN people p ON p.id = f.person_id
       WHERE f.created_by = 'agent' AND f.confidence = 'proposed'
       ORDER BY f.id DESC LIMIT ? OFFSET ?`,
    )
    .all(limit, offset);
  const notes = db
    .query<LinkedNote, [string]>(
      `SELECT fn.fact_id, n.id, n.title, n.body, n.source
       FROM fact_notes fn
       JOIN notes n ON n.id = fn.note_id
       WHERE fn.fact_id IN (SELECT value FROM json_each(?))
       ORDER BY n.id DESC`,
    )
    .all(JSON.stringify(facts.map((fact) => fact.fact_id)));

  const notesByFact = Map.groupBy(notes, (note) => note.fact_id);
  return facts.map((fact) => ({
    ...fact,
    notes: (notesByFact.get(fact.fact_id) ?? []).map(
      ({ id, title, body, source }) => ({ id, title, body, source }),
    ),
  }));
}

export function pagePendingReview(page: {
  limit: number;
  offset: number;
}): Page<PendingReviewItem> {
  return { items: getPendingReview(page), total: getPendingReviewCount() };
}

export function getPendingReviewCount(): number {
  const row = getDb()
    .query<{ count: number }, []>(
      `SELECT COUNT(*) AS count FROM facts WHERE created_by = 'agent' AND confidence = 'proposed'`,
    )
    .get();
  return row?.count ?? 0;
}

/**
 * Accepts a hint. A birth or death date also goes on the person: "likely"
 * replaces the date they have, "unverified" only fills in a missing one.
 */
export function approveProposedFact(
  factId: number,
  confidence: Grade = "unverified",
): Fact | null {
  if (!GRADES.includes(confidence)) throw new Error("Invalid review grade");
  return getDb().transaction(() => {
    const fact = getDb()
      .query<Fact, [string, number]>(
        `UPDATE facts
         SET confidence = ?
         WHERE id = ? AND created_by = 'agent' AND confidence = 'proposed'
         RETURNING *`,
      )
      .get(confidence, factId);
    if (!fact) return null;

    if (
      confidence !== "disputed" &&
      fact.date &&
      (fact.type === "birth" || fact.type === "death")
    ) {
      const field = fact.type === "birth" ? "birth_date" : "death_date";
      const current = requirePerson(fact.person_id)[field];
      if (!current || confidence === "likely") {
        updatePerson(fact.person_id, { [field]: fact.date });
      }
    }
    return fact;
  })();
}

/** An agent taking back its own suggestion isn't a human rejection. */
export function withdrawProposedFact(factId: number): boolean {
  return removeProposal(factId) !== null;
}

function removeProposal(factId: number): Fact | null {
  return getDb()
    .query<Fact, [number]>(
      `DELETE FROM facts WHERE id = ? AND created_by = 'agent' AND confidence = 'proposed'
       RETURNING *`,
    )
    .get(factId);
}

/** Leaves a note behind, so the same fact isn't researched and proposed again. */
export function rejectProposedFact(
  factId: number,
  reason?: string | null,
): boolean {
  const db = getDb();
  return db.transaction(() => {
    // Read the sources before deleting the proposal unlinks them.
    const sources = db
      .query<Pick<Note, "id" | "title">, [number]>(
        `SELECT n.id, n.title FROM fact_notes fn
         JOIN notes n ON n.id = fn.note_id WHERE fn.fact_id = ? ORDER BY n.id`,
      )
      .all(factId);
    const fact = removeProposal(factId);
    if (!fact) return false;
    const why = cleanText(reason);
    addNote({
      title: `Rejected proposal: ${fact.type}`,
      body: [
        `Rejected proposed fact: ${fact.type}: ${fact.value}`,
        fact.date && `Date: ${fact.date}`,
        fact.place && `Place: ${fact.place}`,
        why && `Reason: ${why}`,
        ...sources.map(
          ({ id, title }) =>
            `Source: [${title ?? `Note #${id}`}](/inbox?note=${id})`,
        ),
      ]
        .filter(Boolean)
        .join("\n\n"),
      kind: "lead",
      category: "research",
      status: "processed",
      person_ids: [fact.person_id],
    });
    return true;
  })();
}
