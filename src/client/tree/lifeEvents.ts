import { ALIAS_TYPES } from "../../shared/peopleSearch";
import type {
  FactWithNotes,
  PersonProfile,
  RelatedPerson,
} from "../../shared/types";
import {
  ageAtEvent,
  formatFactType,
  fullName,
  isPendingHint,
} from "../lib/utils";

/** One row of the life story shown beside the tree. */
export interface LifeEvent {
  key: string;
  type: string;
  title: string;
  /** The relative this event is about; their name follows the title. */
  person?: { id: number; name: string };
  date: string | null;
  age: string | null;
  details: string[];
  /** The recorded fact, when the event comes from one. */
  fact?: FactWithNotes;
}

export type ProfileGap = "birth" | "death" | "parents" | "parent";

/** Someone born longer ago than this has almost certainly died. */
const MAX_LIFESPAN_YEARS = 110;

function confirmedFacts(profile: PersonProfile): FactWithNotes[] {
  return profile.facts.filter(
    (fact) => !isPendingHint(fact) && fact.confidence !== "disputed",
  );
}

const isAlias = (fact: FactWithNotes) =>
  ALIAS_TYPES.includes(fact.type.toLowerCase());
const yearOf = (date?: string | null) => date?.slice(0, 4) ?? null;

/**
 * The value and place of a fact without the repetition that imports leave:
 * the value is often the place again, sometimes with a remark after it.
 */
function factDetails(fact: FactWithNotes, title: string): string[] {
  const value = fact.value.trim();
  const place = fact.place?.trim() ?? "";
  if (value.toLowerCase() === title.toLowerCase()) {
    return place ? [place] : [];
  }
  if (!place) return [value];
  if (!value.toLowerCase().startsWith(place.toLowerCase())) {
    return value.toLowerCase().includes(place.toLowerCase())
      ? [value]
      : [value, place];
  }
  const rest = value.slice(place.length);
  // "York" also starts "Yorkshire", where cutting it off would make no sense.
  if (/^[\p{L}\d]/u.test(rest)) return [value, place];
  const remark = rest.replace(/^[\s,;:.–—-]+/, "");
  return remark ? [place, remark] : [place];
}

/** The partner a marriage fact is about, when that can be told. */
function partnerInFact(
  fact: FactWithNotes,
  partners: RelatedPerson[],
): RelatedPerson | undefined {
  const year = yearOf(fact.date);
  const sameYear = partners.filter(
    (p) => year && yearOf(p.start_date) === year,
  );
  if (sameYear.length === 1) return sameYear[0];
  const [only] = partners;
  return partners.length === 1 && (!year || !only.start_date)
    ? only
    : undefined;
}

type EventDraft = Omit<LifeEvent, "age">;

function related(person: RelatedPerson): LifeEvent["person"] {
  return { id: person.id, name: fullName(person) };
}

function factAndMarriageEvents(profile: PersonProfile): EventDraft[] {
  const { person, partners } = profile;
  const spouses = partners.filter((p) => p.relation_type !== "partner");
  const toldByFacts = new Set<number>();
  const personDates: Record<string, string | null> = {
    birth: person.birth_date,
    death: person.death_date,
  };

  const events = confirmedFacts(profile)
    .filter((fact) => !isAlias(fact))
    .map((fact): EventDraft => {
      const title = formatFactType(fact.type);
      const spouse =
        fact.type === "marriage" ? partnerInFact(fact, spouses) : undefined;
      if (spouse) toldByFacts.add(spouse.id);
      return {
        key: `fact-${fact.id}`,
        type: fact.type,
        title: spouse ? "Married" : title,
        person: spouse && related(spouse),
        date: fact.date ?? spouse?.start_date ?? personDates[fact.type] ?? null,
        details: factDetails(fact, title),
        fact,
      };
    });

  for (const partner of partners) {
    // Undated, it would only repeat what the tree already shows.
    if (!partner.start_date || toldByFacts.has(partner.id)) continue;
    events.push({
      key: `partner-${partner.partnership_id ?? partner.id}`,
      type: "marriage",
      title: partner.relation_type === "partner" ? "Partner of" : "Married",
      person: related(partner),
      date: partner.start_date,
      details: [],
    });
  }
  return events;
}

function divorceEvents(partners: RelatedPerson[]): EventDraft[] {
  return partners
    .filter((p) => p.relation_type === "divorced" && p.end_date)
    .map((p) => ({
      key: `divorce-${p.partnership_id ?? p.id}`,
      type: "divorce",
      title: "Divorced",
      person: related(p),
      date: p.end_date ?? null,
      details: [],
    }));
}

const CHILD_WORDS: Record<string, string> = { male: "Son", female: "Daughter" };

function childEvents(children: RelatedPerson[]): EventDraft[] {
  return children
    .filter((child) => child.birth_date && child.relation_type !== "step")
    .map((child) => ({
      key: `child-${child.id}`,
      type: "child",
      title: `${CHILD_WORDS[child.gender ?? ""] ?? "Child"} born`,
      person: related(child),
      date: child.birth_date,
      details: [],
    }));
}

/** Birth and death dates that are set on the person but not told by a fact. */
function vitalEvents(profile: PersonProfile, told: EventDraft[]): EventDraft[] {
  const { birth_date, death_date } = profile.person;
  return [
    { type: "birth", title: "Birth", date: birth_date },
    { type: "death", title: "Death", date: death_date },
  ]
    .filter(({ type, date }) => date && !told.some((e) => e.type === type))
    .map((vital) => ({ ...vital, key: vital.type, details: [] }));
}

const isLast = (type: string) => type === "death" || type === "burial";

/**
 * Text that sorts events by date. Where the month or day is unknown, births
 * lead and deaths close whatever else happened in that period.
 */
function sortKey({ type, date }: EventDraft): string {
  const rank = { birth: 0, death: 2, burial: 3 }[type] ?? 1;
  if (!date) return `${isLast(type) ? "9999" : "0000"}|${rank}`;
  const filler = isLast(type) ? "-99" : "-00";
  const day = date.replace(/~$/, "").padEnd(4).concat(filler, filler);
  const parts = day.split("-").slice(0, 3).join("-");
  return `${parts}|${rank}`;
}

function isAfter(date: string, other: string | null): boolean {
  if (!other) return false;
  const [a, b] = [date.replace("~", ""), other.replace("~", "")];
  const shared = Math.min(a.length, b.length);
  return a.slice(0, shared) > b.slice(0, shared);
}

/**
 * Tells a life in order from facts, marriages and children's births. Events
 * without a date come separately, except births and deaths, whose place in the
 * order is known anyway.
 */
export function buildLifeStory(profile: PersonProfile): {
  dated: LifeEvent[];
  undated: LifeEvent[];
} {
  const { birth_date, death_date } = profile.person;
  const told = factAndMarriageEvents(profile);
  const events = [
    ...told,
    ...vitalEvents(profile, told),
    ...divorceEvents(profile.partners),
    ...childEvents(profile.children),
  ]
    .map((event) => ({ event, key: sortKey(event) }))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
    .map(({ event }): LifeEvent => {
      const lived =
        event.type !== "birth" &&
        event.type !== "burial" &&
        event.date !== null &&
        !isAfter(event.date, death_date);
      return {
        ...event,
        age: lived ? ageAtEvent(birth_date, event.date) : null,
      };
    });
  const hasPlace = (e: LifeEvent) =>
    e.date !== null || e.type === "birth" || isLast(e.type);
  return {
    dated: events.filter(hasPlace),
    undated: events.filter((e) => !hasPlace(e)),
  };
}

/** Other names someone went by. */
export function getAliases(profile: PersonProfile): string[] {
  return profile.facts
    .filter(
      (fact) =>
        fact.confidence !== "proposed" &&
        fact.confidence !== "disputed" &&
        isAlias(fact),
    )
    .map((fact) => fact.value);
}

/** What is still missing about someone and could be filled in. */
export function findGaps(
  profile: PersonProfile,
  currentYear: number,
): ProfileGap[] {
  const { person, parents } = profile;
  const facts = confirmedFacts(profile);
  const dateOf = (type: string, own: string | null) =>
    own ?? facts.find((f) => f.type === type && f.date)?.date ?? null;

  const birth = dateOf("birth", person.birth_date);
  const hasDied =
    facts.some((f) => isLast(f.type)) ||
    (birth !== null &&
      currentYear - Number(yearOf(birth)) > MAX_LIFESPAN_YEARS);

  const gaps: ProfileGap[] = [];
  if (!birth) gaps.push("birth");
  if (hasDied && !dateOf("death", person.death_date)) gaps.push("death");
  if (parents.length === 0) gaps.push("parents");
  if (parents.length === 1) gaps.push("parent");
  return gaps;
}
