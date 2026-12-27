import { inflateRawSync } from "node:zlib";
import { getDb } from "../db/database";
import {
  type ParsedGedcomDate,
  parseDateInput,
  parseGedcomDate,
} from "../shared/dates";
import type {
  FactConfidence,
  GedcomImportMode,
  GedcomImportResult,
  GedcomImportSummary,
  NoteKind,
  NoteStatus,
  ParentChildType,
  PartnershipType,
} from "../shared/types";
import { addFact, linkFactToNote } from "./facts";
import { addNote, linkNoteToPerson } from "./notes";
import { createPerson, getPersonByExternalId, updatePerson } from "./people";
import { addParentChild, addPartnership, isAncestorOf } from "./relationships";

export interface GedcomImportOptions {
  mode?: GedcomImportMode;
  dryRun?: boolean;
}

interface GedNode {
  level: number;
  xref: string | null;
  tag: string;
  value: string;
  children: GedNode[];
}

interface SourceInfo {
  title: string;
  author: string | null;
}

/** EVEN types Kin writes on export for details GEDCOM has no tag for. */
export const PARTNERSHIP_EVENT = "Partnership";
export const PARTNERSHIP_END_EVENT = "Partnership ended";

export const EVENT_TAG_MAP: Record<string, string> = {
  RESI: "residence",
  BURI: "burial",
  _MILT: "military",
  OCCU: "occupation",
  IMMI: "immigration",
  BAPM: "baptism",
  MARR: "marriage",
};

function isZipSignature(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  );
}

function findZipEocd(bytes: Uint8Array, view: DataView): number {
  const minOffset = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) return i;
  }
  throw new Error("Invalid ZIP archive: missing central directory.");
}

function inflateZipEntry(
  bytes: Uint8Array,
  view: DataView,
  localHeaderOffset: number,
  compressedSize: number,
  method: number,
): Uint8Array {
  if (view.getUint32(localHeaderOffset, true) !== 0x04034b50) {
    throw new Error("Invalid ZIP archive: corrupted local header.");
  }
  const localNameLen = view.getUint16(localHeaderOffset + 26, true);
  const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
  const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
  const compressed = bytes.subarray(dataStart, dataStart + compressedSize);

  if (method === 0) return compressed;
  if (method === 8) return inflateRawSync(compressed);
  throw new Error(`Unsupported ZIP compression method (${method}).`);
}

/**
 * Extracts GEDCOM UTF-8 text from either a raw `.ged` buffer or a `.zip` archive
 * containing a `.ged` entry. Uses built-in zlib without shelling out.
 */
export function extractGedcomFromBuffer(
  bytes: Uint8Array,
  fileName?: string,
): string {
  const decoder = new TextDecoder("utf-8");
  if (!isZipSignature(bytes)) {
    if (fileName?.toLowerCase().endsWith(".zip")) {
      throw new Error("Invalid ZIP archive.");
    }
    return decoder.decode(bytes).replace(/^\uFEFF/, "");
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocdOffset = findZipEocd(bytes, view);
  const cdCount = view.getUint16(eocdOffset + 10, true);
  let cdOffset = view.getUint32(eocdOffset + 16, true);

  for (let i = 0; i < cdCount; i++) {
    if (view.getUint32(cdOffset, true) !== 0x02014b50) break;
    const method = view.getUint16(cdOffset + 10, true);
    const compressedSize = view.getUint32(cdOffset + 20, true);
    const nameLen = view.getUint16(cdOffset + 28, true);
    const extraLen = view.getUint16(cdOffset + 30, true);
    const commentLen = view.getUint16(cdOffset + 32, true);
    const localHeaderOffset = view.getUint32(cdOffset + 42, true);

    const entryName = decoder.decode(
      bytes.subarray(cdOffset + 46, cdOffset + 46 + nameLen),
    );
    cdOffset += 46 + nameLen + extraLen + commentLen;

    if (
      entryName.toLowerCase().endsWith(".ged") &&
      !entryName.startsWith("__MACOSX/")
    ) {
      const uncompressed = inflateZipEntry(
        bytes,
        view,
        localHeaderOffset,
        compressedSize,
        method,
      );
      return decoder.decode(uncompressed).replace(/^\uFEFF/, "");
    }
  }

  throw new Error("ZIP archive does not contain a .ged file.");
}

function parseGedcomTree(text: string): GedNode[] {
  const roots: GedNode[] = [];
  const stack: GedNode[] = [];

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trimEnd();
    if (!line.trim()) continue;
    const match = line.match(/^(\d+)\s+(?:(@[^@]+@)\s+)?(\S+)(?: (.*))?$/);
    if (!match) {
      throw new Error(`Invalid GEDCOM line: ${line.slice(0, 80)}`);
    }
    const level = Number(match[1]);
    const node: GedNode = {
      level,
      xref: match[2] ?? null,
      tag: match[3],
      value: match[4] ?? "",
      children: [],
    };
    while (stack.length > 0 && stack[stack.length - 1].level >= level) {
      stack.pop();
    }
    if (stack.length === 0) {
      roots.push(node);
    } else {
      stack[stack.length - 1].children.push(node);
    }
    stack.push(node);
  }
  return roots;
}

function getText(node: GedNode | undefined): string {
  if (!node) return "";
  let out = node.value;
  for (const child of node.children) {
    if (child.tag === "CONT") out += `\n${child.value}`;
    else if (child.tag === "CONC") out += child.value;
  }
  return out.trim();
}

function firstChild(
  node: GedNode | undefined,
  tag: string,
): GedNode | undefined {
  return node?.children.find((c) => c.tag === tag);
}

function allChildren(node: GedNode, tag: string): GedNode[] {
  return node.children.filter((c) => c.tag === tag);
}

function parseNameNode(node: GedNode): {
  first_name: string;
  last_name: string | null;
  full: string;
} {
  let first = firstChild(node, "GIVN")?.value.trim() ?? "";
  let last = firstChild(node, "SURN")?.value.trim() ?? "";

  if (!first && !last) {
    const val = node.value.trim();
    const slashMatch = val.match(/^([^/]*)\/([^/]*)\/(.*)$/);
    if (slashMatch) {
      first = [slashMatch[1].trim(), slashMatch[3].trim()]
        .filter(Boolean)
        .join(" ");
      last = slashMatch[2].trim();
    } else {
      first = val;
    }
  }

  if (!first) first = "Unknown";
  const full = [first, last].filter(Boolean).join(" ");
  return { first_name: first, last_name: last || null, full };
}

/** Keeps "about 1890" as approximate; other qualifiers live on in the vital fact. */
function personDate(parsed: ParsedGedcomDate): string | null {
  return parseDateInput(parsed.raw) ?? parsed.iso;
}

/** Date of a Kin-exported family event, or undefined when it is absent. */
function familyEventDate(
  fam: GedNode,
  type: string,
): string | null | undefined {
  const event = allChildren(fam, "EVEN").find(
    (e) => getText(firstChild(e, "TYPE")) === type,
  );
  if (!event) return undefined;
  return personDate(parseGedcomDate(firstChild(event, "DATE")?.value));
}

function clearDatabaseTables(): void {
  getDb().exec(`
    DELETE FROM tree_changes;
    DELETE FROM atlas_places;
    DELETE FROM fact_notes;
    DELETE FROM note_people;
    DELETE FROM facts;
    DELETE FROM notes;
    DELETE FROM partnerships;
    DELETE FROM parent_child;
    DELETE FROM people;
    DELETE FROM sqlite_sequence;
  `);
}

class GedcomImporter {
  readonly mode: GedcomImportMode;
  readonly dryRun: boolean;
  readonly sources = new Map<string, SourceInfo>();
  readonly noteCache = new Map<string, number>();
  readonly factCache = new Map<string, number>();
  readonly indiToId = new Map<string, number>();
  /** Explicit links from FAMC/PEDI, keyed by "child xref|family xref". */
  readonly pedigrees = new Map<string, ParentChildType>();
  readonly warnings: string[] = [];
  readonly summary: GedcomImportSummary;
  private nextVirtualId = -1;

  constructor(
    roots: GedNode[],
    mode: GedcomImportMode,
    dryRun: boolean,
    unbundledMedia: number,
  ) {
    this.mode = mode;
    this.dryRun = dryRun;
    this.summary = {
      people_created: 0,
      people_updated: 0,
      partnerships: 0,
      parent_child: 0,
      facts_created: 0,
      notes_created: 0,
      unbundled_media: unbundledMedia,
    };

    if (unbundledMedia > 0) {
      this.warnings.push(
        `${unbundledMedia} media reference${unbundledMedia === 1 ? "" : "s"} (OBJE) skipped because GEDCOM exports do not include image files.`,
      );
    }

    for (const node of roots) {
      if (node.tag === "SOUR" && node.xref) {
        this.sources.set(node.xref, {
          title: getText(firstChild(node, "TITL")) || node.xref,
          author: getText(firstChild(node, "AUTH")) || null,
        });
      }
    }
  }

  seedMergeCaches(): void {
    const db = getDb();
    const existingNotes = db
      .query<
        {
          id: number;
          title: string | null;
          body: string;
          source: string | null;
        },
        []
      >(`SELECT id, title, body, source FROM notes`)
      .all();
    for (const n of existingNotes) {
      this.noteCache.set(`${n.title ?? ""}|${n.body}|${n.source ?? ""}`, n.id);
    }

    const existingFacts = db
      .query<
        {
          id: number;
          person_id: number;
          type: string;
          value: string;
          date: string | null;
          place: string | null;
        },
        []
      >(`SELECT id, person_id, type, value, date, place FROM facts`)
      .all();
    for (const f of existingFacts) {
      this.factCache.set(
        `${f.person_id}|${f.type}|${f.value}|${f.date ?? ""}|${f.place ?? ""}`,
        f.id,
      );
    }
  }

  parseDate(raw: string | undefined, context: string): ParsedGedcomDate {
    const parsed = parseGedcomDate(raw);
    if (parsed.raw && !parsed.iso) {
      this.warnings.push(`Unparsed date "${parsed.raw}" (${context}).`);
    }
    return parsed;
  }

  ensureNote(input: {
    title: string | null;
    body: string;
    source: string | null;
    kind: NoteKind;
    status: NoteStatus;
    personIds: number[];
  }): number {
    const key = `${input.title ?? ""}|${input.body}|${input.source ?? ""}`;
    const existingId = this.noteCache.get(key);
    if (existingId !== undefined) {
      this.linkExistingNote(existingId, input.personIds);
      return existingId;
    }

    this.summary.notes_created++;
    if (this.dryRun) {
      const vid = this.nextVirtualId--;
      this.noteCache.set(key, vid);
      return vid;
    }

    const note = addNote({
      title: input.title,
      body: input.body,
      source: input.source,
      kind: input.kind,
      status: input.status,
      person_ids: input.personIds.filter((id) => id > 0),
    });
    this.noteCache.set(key, note.id);
    return note.id;
  }

  private linkExistingNote(noteId: number, personIds: number[]): void {
    if (this.dryRun || noteId <= 0) return;
    for (const pid of personIds) {
      if (pid > 0) linkNoteToPerson(noteId, pid);
    }
  }

  ensureFact(input: {
    personId: number;
    type: string;
    value: string;
    date?: string | null;
    place?: string | null;
    confidence: FactConfidence;
    noteIds?: number[];
  }): void {
    const key = `${input.personId}|${input.type}|${input.value}|${input.date ?? ""}|${input.place ?? ""}`;
    const existingId = this.factCache.get(key);
    if (existingId !== undefined) {
      this.linkExistingFact(existingId, input.noteIds);
      return;
    }

    this.summary.facts_created++;
    if (this.dryRun) {
      this.factCache.set(key, this.nextVirtualId--);
      return;
    }

    const fact = addFact({
      person_id: input.personId,
      type: input.type,
      value: input.value,
      date: input.date ?? null,
      place: input.place ?? null,
      confidence: input.confidence,
      created_by: "user",
      note_ids: input.noteIds?.filter((id) => id > 0),
    });
    this.factCache.set(key, fact.id);
  }

  private linkExistingFact(factId: number, noteIds?: number[]): void {
    if (this.dryRun || factId <= 0 || !noteIds?.length) return;
    for (const nid of noteIds) {
      if (nid > 0) linkFactToNote(factId, nid);
    }
  }

  ensureCitationNote(sourNode: GedNode, personId: number): number | null {
    const src = this.sources.get(sourNode.value.trim());
    if (!src) return null;

    const page = getText(firstChild(sourNode, "PAGE"));
    const www = getText(firstChild(firstChild(sourNode, "DATA"), "WWW"));
    const apid = getText(firstChild(sourNode, "_APID"));

    const bodyParts = [
      page || null,
      www && !page.includes(www) ? `URL: ${www}` : null,
      apid ? `Ancestry APID: ${apid}` : null,
    ].filter((v): v is string => v !== null);

    return this.ensureNote({
      title: src.title,
      body: bodyParts.join("\n") || `Cited source: ${src.title}`,
      source: src.author ? `${src.author} — ${src.title}` : src.title,
      kind: "evidence",
      status: "processed",
      personIds: [personId],
    });
  }

  collectCitationNoteIds(parentNode: GedNode, personId: number): number[] {
    const ids: number[] = [];
    for (const s of allChildren(parentNode, "SOUR")) {
      const noteId = this.ensureCitationNote(s, personId);
      if (noteId !== null && !ids.includes(noteId)) ids.push(noteId);
    }
    return ids;
  }

  private upsertIndividual(
    xref: string,
    name: { first_name: string; last_name: string | null },
    birthIso: string | null,
    deathIso: string | null,
    gender: string | null,
  ): number {
    const existing = this.mode === "merge" ? getPersonByExternalId(xref) : null;
    if (existing) {
      this.summary.people_updated++;
      if (!this.dryRun) {
        updatePerson(existing.id, {
          first_name: name.first_name,
          last_name: name.last_name,
          birth_date: birthIso ?? existing.birth_date,
          death_date: deathIso ?? existing.death_date,
          gender: gender ?? existing.gender,
        });
      }
      return existing.id;
    }

    this.summary.people_created++;
    if (this.dryRun) return this.nextVirtualId--;

    return createPerson({
      first_name: name.first_name,
      last_name: name.last_name,
      birth_date: birthIso,
      death_date: deathIso,
      gender,
      external_id: xref,
      created_by: "user",
    }).id;
  }

  private importVitalFact(
    node: GedNode | undefined,
    type: "birth" | "death",
    parsedDate: ParsedGedcomDate,
    personId: number,
  ): void {
    if (!node) return;
    const place = getText(firstChild(node, "PLAC")) || null;
    const noteText = getText(firstChild(node, "NOTE")) || null;
    const noteIds = this.collectCitationNoteIds(node, personId);
    if (!place && !noteText && !parsedDate.isRangeOrApprox && !noteIds.length) {
      return;
    }
    const valueParts = [
      parsedDate.isRangeOrApprox ? parsedDate.raw : null,
      place,
      noteText,
    ].filter(Boolean);
    this.ensureFact({
      personId,
      type,
      value: valueParts.join(" — ") || (type === "birth" ? "Birth" : "Death"),
      date: parsedDate.iso,
      place,
      confidence: parsedDate.isRangeOrApprox ? "likely" : "verified",
      noteIds,
    });
  }

  private importStandardEvent(
    child: GedNode,
    factType: string,
    personId: number,
    personName: string,
  ): void {
    const parsedDate = this.parseDate(
      firstChild(child, "DATE")?.value,
      `${personName} ${factType}`,
    );
    const place = getText(firstChild(child, "PLAC")) || null;
    const noteText = getText(firstChild(child, "NOTE")) || null;
    const rawVal = child.value.trim() || null;
    const noteIds = this.collectCitationNoteIds(child, personId);

    const valueParts = [
      rawVal,
      noteText,
      !rawVal && !noteText ? place : null,
      parsedDate.isRangeOrApprox && parsedDate.raw
        ? `(${parsedDate.raw})`
        : null,
    ].filter(Boolean);

    this.ensureFact({
      personId,
      type: factType,
      value: valueParts.join(" — ") || factType,
      date: parsedDate.iso,
      place,
      confidence: "verified",
      noteIds,
    });
  }

  private importCustomFact(
    child: GedNode,
    personId: number,
    personName: string,
  ): void {
    const subType = (
      getText(firstChild(child, "TYPE")) || "fact"
    ).toLowerCase();
    const noteText = getText(firstChild(child, "NOTE")) || child.value.trim();
    if (!noteText) return;
    const parsedDate = this.parseDate(
      firstChild(child, "DATE")?.value,
      `${personName} ${subType}`,
    );
    this.ensureFact({
      personId,
      type: subType,
      value: noteText,
      date: parsedDate.iso,
      place: getText(firstChild(child, "PLAC")) || null,
      confidence: noteText.toLowerCase().includes("unconfirmed")
        ? "unverified"
        : "verified",
      noteIds: this.collectCitationNoteIds(child, personId),
    });
  }

  private importEvenTag(
    child: GedNode,
    personId: number,
    personName: string,
  ): void {
    const evType = getText(firstChild(child, "TYPE")) || "event";
    const noteText = getText(firstChild(child, "NOTE")) || null;
    const parsedDate = this.parseDate(
      firstChild(child, "DATE")?.value,
      `${personName} ${evType}`,
    );
    const place = getText(firstChild(child, "PLAC")) || null;

    if (/^(Research lead|Possible )/i.test(evType)) {
      const bodyParts = [
        parsedDate.raw ? `Date: ${parsedDate.raw}` : null,
        place ? `Place: ${place}` : null,
        noteText || evType,
      ].filter(Boolean);
      this.ensureNote({
        title: evType,
        body: bodyParts.join("\n"),
        source: "Ancestry GEDCOM",
        kind: "lead",
        status: "researching",
        personIds: [personId],
      });
      return;
    }

    const factType = evType.toLowerCase().replace(/\s+/g, "_");
    const valueParts = [
      child.value.trim() || null,
      noteText,
      place,
      parsedDate.isRangeOrApprox ? `(${parsedDate.raw})` : null,
    ].filter(Boolean);
    this.ensureFact({
      personId,
      type: factType,
      value: valueParts.join(" — ") || evType,
      date: parsedDate.iso,
      place,
      confidence: "verified",
      noteIds: this.collectCitationNoteIds(child, personId),
    });
  }

  private importNoteTag(
    child: GedNode,
    personId: number,
    personName: string,
  ): void {
    const body = getText(child);
    if (!body) return;
    const isProvisional = /provisional|not proven|unresolved|working/i.test(
      body,
    );
    this.ensureNote({
      title: `Research notes — ${personName}`,
      body,
      source: "Ancestry GEDCOM",
      kind: isProvisional ? "lead" : "evidence",
      status: isProvisional ? "researching" : "processed",
      personIds: [personId],
    });
  }

  private importWebLinkTag(child: GedNode, personId: number): void {
    const urlOrNote = getText(firstChild(child, "NOTE")) || child.value.trim();
    if (!urlOrNote) return;
    this.ensureNote({
      title: getText(firstChild(child, "TITL")) || "Web link",
      body: urlOrNote,
      source: "Ancestry GEDCOM web link",
      kind: "evidence",
      status: "processed",
      personIds: [personId],
    });
  }

  private importIndiChild(
    child: GedNode,
    personId: number,
    personName: string,
  ): void {
    if (child.tag in EVENT_TAG_MAP) {
      this.importStandardEvent(
        child,
        EVENT_TAG_MAP[child.tag],
        personId,
        personName,
      );
      return;
    }
    switch (child.tag) {
      case "FACT":
        this.importCustomFact(child, personId, personName);
        break;
      case "EVEN":
        this.importEvenTag(child, personId, personName);
        break;
      case "NOTE":
        this.importNoteTag(child, personId, personName);
        break;
      case "_WLNK":
        this.importWebLinkTag(child, personId);
        break;
      case "SOUR":
        this.ensureCitationNote(child, personId);
        break;
    }
  }

  /** Notes explicit pedigree types, applied when the family is imported. */
  private rememberPedigrees(indi: GedNode): void {
    for (const famc of allChildren(indi, "FAMC")) {
      const pedigree = getText(firstChild(famc, "PEDI")).toLowerCase();
      if (
        pedigree === "birth" ||
        pedigree === "adopted" ||
        pedigree === "step"
      ) {
        this.pedigrees.set(
          `${indi.xref}|${famc.value.trim()}`,
          pedigree === "birth"
            ? "biological"
            : pedigree === "adopted"
              ? "adoptive"
              : "step",
        );
      }
    }
  }

  importIndividual(indi: GedNode): void {
    if (!indi.xref) return;
    const nameNodes = allChildren(indi, "NAME");
    const primaryName =
      nameNodes.length > 0
        ? parseNameNode(nameNodes[0])
        : { first_name: "Unknown", last_name: null, full: "Unknown" };

    const birt = firstChild(indi, "BIRT");
    const deat = firstChild(indi, "DEAT");
    const birtDate = this.parseDate(
      firstChild(birt, "DATE")?.value,
      `${primaryName.full} birth`,
    );
    const deatDate = this.parseDate(
      firstChild(deat, "DATE")?.value,
      `${primaryName.full} death`,
    );

    const sexRaw = firstChild(indi, "SEX")?.value?.trim().toUpperCase();
    const gender =
      sexRaw === "M"
        ? "male"
        : sexRaw === "F"
          ? "female"
          : sexRaw === "X"
            ? "other"
            : null;

    const personId = this.upsertIndividual(
      indi.xref,
      primaryName,
      personDate(birtDate),
      personDate(deatDate),
      gender,
    );
    this.indiToId.set(indi.xref, personId);
    this.rememberPedigrees(indi);

    const seenNames = new Set<string>([primaryName.full.toLowerCase()]);
    for (const altNode of nameNodes.slice(1)) {
      const alt = parseNameNode(altNode);
      const key = alt.full.toLowerCase();
      if (seenNames.has(key)) continue;
      seenNames.add(key);
      this.ensureFact({
        personId,
        type: "aka",
        value: alt.full,
        confidence: "verified",
        noteIds: this.collectCitationNoteIds(altNode, personId),
      });
    }

    this.importVitalFact(birt, "birth", birtDate, personId);
    this.importVitalFact(deat, "death", deatDate, personId);

    for (const child of indi.children) {
      this.importIndiChild(child, personId, primaryName.full);
    }
  }

  private importFamilyMarriage(
    marr: GedNode | undefined,
    husbId: number,
    wifeId: number,
    marrDate: ParsedGedcomDate,
  ): void {
    if (!marr) return;
    const marrPlace = getText(firstChild(marr, "PLAC")) || null;
    const marrNote = getText(firstChild(marr, "NOTE")) || null;
    if (!marrPlace && !marrNote) return;

    const noteIds: number[] = [];
    if (marrNote) {
      noteIds.push(
        this.ensureNote({
          title: "Marriage record",
          body: marrNote,
          source: "Ancestry GEDCOM",
          kind: "evidence",
          status: "processed",
          personIds: [husbId, wifeId],
        }),
      );
    }
    const value =
      [marrPlace, marrNote].filter(Boolean).join(" — ") || "Marriage";
    for (const personId of [husbId, wifeId]) {
      this.ensureFact({
        personId,
        type: "marriage",
        value,
        date: marrDate.iso,
        place: marrPlace,
        confidence: "verified",
        noteIds,
      });
    }
  }

  private linkFamilyChildren(fam: GedNode, parentIds: number[]): void {
    for (const chil of allChildren(fam, "CHIL")) {
      const childXref = chil.value.trim();
      const chilId = this.indiToId.get(childXref);
      if (chilId === undefined) continue;
      const type =
        this.pedigrees.get(`${childXref}|${fam.xref}`) ?? "unspecified";
      for (const parentId of parentIds) {
        if (parentId === chilId || isAncestorOf(chilId, parentId)) {
          this.warnings.push(
            `Skipped a parent link in family ${fam.xref ?? ""}: ${childXref} would become their own ancestor.`,
          );
          continue;
        }
        this.summary.parent_child++;
        if (!this.dryRun) {
          addParentChild(parentId, chilId, type, "user");
        }
      }
    }
  }

  private importPartnership(
    fam: GedNode,
    husbId: number,
    wifeId: number,
    marrDate: ParsedGedcomDate,
  ): void {
    const div = firstChild(fam, "DIV");
    // Some programs write "N" to say there was no divorce.
    const divorced = div !== undefined && div.value.trim() !== "N";
    const divDate = this.parseDate(
      divorced ? firstChild(div, "DATE")?.value : undefined,
      `Family ${fam.xref ?? ""} divorce`,
    );
    this.summary.partnerships++;
    if (this.dryRun) return;

    const partneredOn = familyEventDate(fam, PARTNERSHIP_EVENT);
    let type: PartnershipType = "married";
    if (divorced) type = "divorced";
    else if (!firstChild(fam, "MARR") && partneredOn !== undefined)
      type = "partner";
    addPartnership(
      husbId,
      wifeId,
      type,
      partneredOn ?? personDate(marrDate),
      personDate(divDate) ??
        familyEventDate(fam, PARTNERSHIP_END_EVENT) ??
        null,
    );
  }

  importFamily(fam: GedNode): void {
    const husbXref = firstChild(fam, "HUSB")?.value.trim();
    const wifeXref = firstChild(fam, "WIFE")?.value.trim();
    const husbId = husbXref ? this.indiToId.get(husbXref) : undefined;
    const wifeId = wifeXref ? this.indiToId.get(wifeXref) : undefined;

    if (husbId !== undefined && wifeId !== undefined) {
      const marr = firstChild(fam, "MARR");
      const marrDate = this.parseDate(
        firstChild(marr, "DATE")?.value,
        `Family ${fam.xref ?? ""} marriage`,
      );
      this.importPartnership(fam, husbId, wifeId, marrDate);
      this.importFamilyMarriage(marr, husbId, wifeId, marrDate);
    }

    const parentIds = [husbId, wifeId].filter(
      (id): id is number => id !== undefined,
    );
    this.linkFamilyChildren(fam, parentIds);
  }
}

export function importGedcom(
  gedcomText: string,
  options: GedcomImportOptions = {},
): GedcomImportResult {
  const mode: GedcomImportMode = options.mode ?? "merge";
  const dryRun = options.dryRun ?? false;
  const roots = parseGedcomTree(gedcomText.replace(/^\uFEFF/, ""));

  const indiNodes = roots.filter((n) => n.tag === "INDI" && n.xref);
  if (indiNodes.length === 0) {
    throw new Error("No individuals (INDI records) found in GEDCOM file.");
  }
  const famNodes = roots.filter((n) => n.tag === "FAM");
  const objeCount = roots.filter((n) => n.tag === "OBJE").length;

  const importer = new GedcomImporter(roots, mode, dryRun, objeCount);

  const run = () => {
    if (!dryRun && mode === "replace") clearDatabaseTables();
    if (mode === "merge") importer.seedMergeCaches();
    for (const indi of indiNodes) importer.importIndividual(indi);
    for (const fam of famNodes) importer.importFamily(fam);
  };

  if (dryRun) {
    run();
  } else {
    getDb().transaction(run)();
  }

  return {
    mode,
    dry_run: dryRun,
    summary: importer.summary,
    warnings: importer.warnings,
  };
}
