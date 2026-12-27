import type {
  Fact,
  ParentChildType,
  Partnership,
  Person,
} from "../shared/types";
import { listFactsForPerson } from "./facts";
import {
  EVENT_TAG_MAP,
  PARTNERSHIP_END_EVENT,
  PARTNERSHIP_EVENT,
} from "./gedcom";
import { listNotesForPerson } from "./notes";
import { listPeople } from "./people";
import { listParentChildEdges, listPartnerships } from "./relationships";

const MAX_LINE_CHARS = 180;
const MONTHS = "JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split(" ");
const FACT_TAGS = new Map(
  Object.entries(EVENT_TAG_MAP)
    .filter(([tag]) => tag !== "MARR") // a family event, not a personal one
    .map(([tag, type]) => [type, tag]),
);

interface Family {
  xref: string;
  parents: number[];
  partnership?: Partnership;
  children: Array<{ id: number; type: ParentChildType }>;
}

function gedcomDate(stored: string): string {
  const [year, month, day] = stored.replace(/~$/, "").split("-");
  const parts = [
    day ? String(Number(day)) : null,
    month ? MONTHS[Number(month) - 1] : null,
    year,
  ];
  const text = parts.filter(Boolean).join(" ");
  return stored.endsWith("~") ? `ABT ${text}` : text;
}

/** Splits long lines for CONC, never next to a space (readers trim those). */
function splitLongLine(line: string): string[] {
  const chars = [...line];
  const chunks: string[] = [];
  let start = 0;
  while (chars.length - start > MAX_LINE_CHARS) {
    let end = start + MAX_LINE_CHARS;
    while (
      end > start + 1 &&
      (/\s/.test(chars[end]) || /\s/.test(chars[end - 1]))
    ) {
      end--;
    }
    chunks.push(chars.slice(start, end).join(""));
    start = end;
  }
  chunks.push(chars.slice(start).join(""));
  return chunks;
}

class GedcomWriter {
  private readonly lines: string[] = [];

  add(level: number, tag: string, value?: string | null): void {
    const [first, ...rest] = (value ?? "").split(/\r?\n/).map(splitLongLine);
    this.push(level, tag, first[0]);
    for (const chunk of first.slice(1)) this.push(level + 1, "CONC", chunk);
    for (const [head, ...tail] of rest) {
      this.push(level + 1, "CONT", head);
      for (const chunk of tail) this.push(level + 1, "CONC", chunk);
    }
  }

  addIf(level: number, tag: string, value?: string | null): void {
    if (value) this.add(level, tag, value);
  }

  addDate(level: number, stored?: string | null): void {
    if (stored) this.add(level, "DATE", gedcomDate(stored));
  }

  toString(): string {
    return `${this.lines.join("\n")}\n`;
  }

  private push(level: number, tag: string, value: string): void {
    this.lines.push(value ? `${level} ${tag} ${value}` : `${level} ${tag}`);
  }
}

function assignXrefs(people: Person[]): Map<number, string> {
  const xrefs = new Map<number, string>();
  const used = new Set<string>();
  for (const { id, external_id } of people) {
    if (external_id && /^@[^@\s]+@$/.test(external_id)) {
      xrefs.set(id, external_id);
      used.add(external_id);
    }
  }
  for (const { id } of people) {
    if (xrefs.has(id)) continue;
    let xref = `@KIN${id}@`;
    while (used.has(xref)) xref = xref.replace("@KIN", "@KINX");
    xrefs.set(id, xref);
    used.add(xref);
  }
  return xrefs;
}

/** GEDCOM families hold at most two parents, who share one link type per child. */
function buildFamilies(): Family[] {
  const families: Family[] = [];
  const byParents = new Map<string, Family>();

  const familyFor = (parents: number[]): Family => {
    const key = [...parents].sort((a, b) => a - b).join("-");
    let family = byParents.get(key);
    if (!family) {
      family = { xref: `@F${families.length + 1}@`, parents, children: [] };
      byParents.set(key, family);
      families.push(family);
    }
    return family;
  };

  for (const partnership of listPartnerships()) {
    familyFor([partnership.person_a_id, partnership.person_b_id]).partnership =
      partnership;
  }

  const edgesByChild = Map.groupBy(listParentChildEdges(), (e) => e.child_id);
  for (const [childId, edges] of edgesByChild) {
    const remaining = [...edges];
    while (remaining.length > 0) {
      const edge = remaining.shift();
      if (!edge) break;
      // A two-parent FAM would imply a partnership on reimport. Keep separate
      // parent links separate unless Kin actually records the couple.
      const mate = remaining.find(
        (e) =>
          e.type === edge.type &&
          byParents.has(
            [edge.parent_id, e.parent_id].sort((a, b) => a - b).join("-"),
          ),
      );
      if (mate) remaining.splice(remaining.indexOf(mate), 1);
      const parents = mate
        ? [edge.parent_id, mate.parent_id]
        : [edge.parent_id];
      familyFor(parents).children.push({ id: childId, type: edge.type });
    }
  }
  return families;
}

const gedcomName = (first: string, last?: string | null) =>
  `${first.replaceAll("/", " ")} /${(last ?? "").replaceAll("/", " ")}/`;

function writeVital(
  out: GedcomWriter,
  tag: "BIRT" | "DEAT",
  date: string | null,
  fact: Fact | undefined,
): void {
  if (!date && !fact) return;
  out.add(1, tag);
  out.addDate(2, date ?? fact?.date);
  out.addIf(2, "PLAC", fact?.place);
  if (fact && fact.value !== fact.place) out.add(2, "NOTE", fact.value);
}

function writeFact(out: GedcomWriter, fact: Fact): void {
  if (fact.type === "aka") {
    out.add(1, "NAME", gedcomName(fact.value));
    return;
  }
  const tag = FACT_TAGS.get(fact.type);
  if (!tag) {
    out.add(1, "FACT", fact.value);
    out.add(2, "TYPE", fact.type);
  } else if (tag === "OCCU") {
    out.add(1, tag, fact.value);
  } else {
    out.add(1, tag);
    if (fact.value !== fact.place) out.add(2, "NOTE", fact.value);
  }
  out.addDate(2, fact.date);
  out.addIf(2, "PLAC", fact.place);
}

function writeFamilyLinks(
  out: GedcomWriter,
  personId: number,
  families: Family[],
): void {
  for (const family of families) {
    const link = family.children.find((c) => c.id === personId);
    if (link) {
      out.add(1, "FAMC", family.xref);
      if (link.type !== "unspecified") {
        out.add(
          2,
          "PEDI",
          { biological: "birth", adoptive: "adopted", step: "step" }[link.type],
        );
      }
    }
    if (family.parents.includes(personId)) out.add(1, "FAMS", family.xref);
  }
}

function writePerson(
  out: GedcomWriter,
  person: Person,
  xref: string,
  families: Family[],
): void {
  out.add(0, xref, "INDI");
  out.add(1, "NAME", gedcomName(person.first_name, person.last_name));
  out.add(2, "GIVN", person.first_name);
  out.addIf(2, "SURN", person.last_name);
  if (person.gender) {
    out.add(1, "SEX", { male: "M", female: "F", other: "X" }[person.gender]);
  }

  // Proposed facts are unreviewed suggestions, so they stay in Kin.
  const facts = listFactsForPerson(person.id).filter(
    (f) => f.confidence !== "proposed" && f.confidence !== "disputed",
  );
  const birth = facts.find((f) => f.type === "birth");
  const death = facts.find((f) => f.type === "death");
  writeVital(out, "BIRT", person.birth_date, birth);
  writeVital(out, "DEAT", person.death_date, death);
  for (const fact of facts) {
    if (fact !== birth && fact !== death) writeFact(out, fact);
  }

  out.addIf(1, "NOTE", person.bio);
  for (const note of listNotesForPerson(person.id)) {
    const source = note.source ? `Source: ${note.source}` : null;
    out.add(
      1,
      "NOTE",
      [note.title, note.body, source].filter(Boolean).join("\n"),
    );
  }

  writeFamilyLinks(out, person.id, families);
}

function writePartnership(out: GedcomWriter, partnership: Partnership): void {
  if (partnership.type === "partner") {
    out.add(1, "EVEN");
    out.add(2, "TYPE", PARTNERSHIP_EVENT);
  } else {
    out.add(1, "MARR", partnership.start_date ? null : "Y");
  }
  out.addDate(2, partnership.start_date);
  if (partnership.type === "divorced") {
    out.add(1, "DIV", partnership.end_date ? null : "Y");
    out.addDate(2, partnership.end_date);
  } else if (partnership.end_date) {
    out.add(1, "EVEN");
    out.add(2, "TYPE", PARTNERSHIP_END_EVENT);
    out.addDate(2, partnership.end_date);
  }
}

function writeFamily(
  out: GedcomWriter,
  family: Family,
  people: Map<number, Person>,
  xrefs: Map<number, string>,
): void {
  out.add(0, family.xref, "FAM");
  const [first, second] = family.parents;
  const firstIsWife =
    people.get(first)?.gender === "female" ||
    (second !== undefined && people.get(second)?.gender === "male");
  out.add(1, firstIsWife ? "WIFE" : "HUSB", xrefs.get(first));
  if (second !== undefined) {
    out.add(1, firstIsWife ? "HUSB" : "WIFE", xrefs.get(second));
  }
  for (const child of family.children) out.add(1, "CHIL", xrefs.get(child.id));

  if (family.partnership) writePartnership(out, family.partnership);
}

export function exportGedcom(): string {
  const people = listPeople();
  const peopleById = new Map<number, Person>(people.map((p) => [p.id, p]));
  const xrefs = assignXrefs(people);
  const families = buildFamilies();

  const out = new GedcomWriter();
  out.add(0, "HEAD");
  out.add(1, "SOUR", "KIN");
  out.add(1, "GEDC");
  out.add(2, "VERS", "5.5.1");
  out.add(2, "FORM", "LINEAGE-LINKED");
  out.add(1, "CHAR", "UTF-8");
  for (const person of people) {
    writePerson(out, person, xrefs.get(person.id) ?? "", families);
  }
  for (const family of families) writeFamily(out, family, peopleById, xrefs);
  out.add(0, "TRLR");
  return out.toString();
}
