export type CreatedBy = "user" | "agent";
export type ParentChildType =
  "unspecified" | "biological" | "adoptive" | "step";
export type PartnershipType = "married" | "partner" | "divorced";
export const NOTE_CATEGORIES = [
  "source",
  "memory",
  "research",
  "story",
] as const;
export type NoteCategory = (typeof NOTE_CATEGORIES)[number];
export type NoteKind = "hearsay" | "lead" | "evidence";
export type NoteStatus = "inbox" | "researching" | "processed" | "disproved";
export const GRADES = [
  "unverified",
  "likely",
  "documented",
  "strongly_supported",
  "verified_primary",
  "disputed",
] as const;
export const CONFIDENCES = [...GRADES, "verified", "proposed"] as const;
export type Grade = (typeof GRADES)[number];
export type FactConfidence = (typeof CONFIDENCES)[number];
export const gradeLabel: Record<FactConfidence, string> = {
  unverified: "Candidate",
  likely: "Likely",
  documented: "Documented",
  strongly_supported: "Strongly Supported",
  verified_primary: "Verified Primary",
  disputed: "Disputed",
  verified: "Verified (legacy)",
  proposed: "Proposed",
};
export type Gender = "male" | "female" | "other";

export interface Person {
  id: number;
  slug: string;
  first_name: string;
  last_name: string | null;
  birth_date: string | null;
  death_date: string | null;
  bio: string | null;
  photo_path: string | null;
  gender: Gender | null;
  external_id: string | null;
  created_by: CreatedBy;
}

/** One stretch of a longer list, with how many the whole list holds. */
export interface Page<T> {
  items: T[];
  total: number;
}

export type PeopleSort = "name" | "birth" | "facts";

export interface PersonSummary extends Person {
  aliases: string[];
  fact_count: number;
  note_count: number;
}

export interface RelationshipEvidence extends Note {
  link_id: number;
  explanation: string | null;
}

export interface RelationshipNoteInput {
  person_id: number;
  relative_id: number;
  relation: RelationKind;
  note_id: number;
  explanation?: string | null;
}

export interface RelatedPerson extends Person {
  relation_type: string;
  /** Who added the link, as opposed to the person. Inferred siblings have no link. */
  link_created_by?: CreatedBy | null;
  evidence?: RelationshipEvidence[];
  partnership_id?: number;
  start_date?: string | null;
  end_date?: string | null;
}

export interface Fact {
  id: number;
  person_id: number;
  type: string;
  value: string;
  date: string | null;
  place: string | null;
  confidence: FactConfidence;
  created_by: CreatedBy;
}

export interface FactWithNotes extends Fact {
  notes: Array<{ id: number; title: string | null; kind: NoteKind }>;
}

export interface Attachment {
  id: number;
  note_id: number;
  file_path: string;
  original_name: string;
}

export interface Note {
  id: number;
  title: string | null;
  body: string;
  source: string | null;
  kind: NoteKind;
  category: NoteCategory | null;
  attachments: Attachment[];
  status: NoteStatus;
  created_at: string;
}

export interface InboxNote extends Note {
  tagged_people: string | null;
  tagged_person_ids?: string | null;
}

export interface PersonProfile {
  person: Person;
  parents: RelatedPerson[];
  children: RelatedPerson[];
  partners: RelatedPerson[];
  siblings: RelatedPerson[];
  facts: FactWithNotes[];
  notes: Note[];
}

export interface TreePerson {
  id: number;
  first_name: string;
  last_name: string | null;
  birth_date: string | null;
  death_date: string | null;
  photo_path: string | null;
  gender: Gender | null;
  fact_count: number;
  note_count: number;
  pending_hint_count: number;
}

export interface ParentChildEdge {
  parent_id: number;
  child_id: number;
  type: ParentChildType;
  created_by: CreatedBy;
}

export interface Partnership {
  id: number;
  person_a_id: number;
  person_b_id: number;
  type: PartnershipType;
  start_date: string | null;
  end_date: string | null;
  created_by: CreatedBy;
}

export type PartnershipDetails = Pick<
  Partnership,
  "type" | "start_date" | "end_date"
>;

export interface TreeData {
  people: TreePerson[];
  parent_child: ParentChildEdge[];
  partnerships: Partnership[];
  /** The person using Kin, once they have said "This is me". */
  self_id: number | null;
}

export type GedcomImportMode = "merge" | "replace";

export interface GedcomImportSummary {
  people_created: number;
  people_updated: number;
  partnerships: number;
  parent_child: number;
  facts_created: number;
  notes_created: number;
  unbundled_media: number;
}

export interface GedcomImportResult {
  mode: GedcomImportMode;
  dry_run: boolean;
  summary: GedcomImportSummary;
  warnings: string[];
}

export interface PendingReviewItem {
  fact_id: number;
  person_id: number;
  person_name: string;
  person_slug: string;
  birth_date: string | null;
  death_date: string | null;
  type: string;
  value: string;
  date: string | null;
  place: string | null;
  confidence: FactConfidence;
  created_by: CreatedBy;
  notes: Array<Pick<Note, "id" | "title" | "body" | "source">>;
}

export type RelationKind = "parent" | "child" | "partner" | "sibling";

export interface TreeChange {
  id: number;
  operation: string;
  payload: string;
  reason: string | null;
}

export interface AtlasEvent {
  id: number;
  name: string;
  slug: string;
  type: string;
  date: string | null;
  place: string | null;
  latitude: number | null;
  longitude: number | null;
  confidence: FactConfidence;
}
