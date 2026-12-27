import { Pencil, Trash2 } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";
import { flushSync } from "react-dom";
import { formatDate } from "../../../shared/dates";
import type { FactWithNotes, Person } from "../../../shared/types";
import { gradeLabel } from "../../../shared/types";
import { api } from "../../api";
import { LoadMore } from "../../components/ui/LoadMore";
import { AddButton, Remarks } from "../../components/ui/primitives";
import { useLazyItems } from "../../lib/lazyList";
import { useUndoableRemoval } from "../../lib/useUndoableRemoval";
import { ageAtEvent, cn, formatFactType } from "../../lib/utils";
import { ProfileSection } from "./ProfileSection";

function TimelineDot({ className }: { className: string }) {
  return (
    <span
      className={cn(
        "absolute left-0 top-2.5 h-3.5 w-3.5 rounded-full border-2 transition-colors",
        className,
      )}
    />
  );
}

/** When it happened, in a column of its own so dates line up down the rail. */
function TimelineDate({
  date,
  age,
}: {
  date: string | null;
  age: string | null;
}) {
  return (
    <span className="w-22 shrink-0 text-xs leading-5 text-ink-subtle tabular-nums">
      {date ? <span className="block">{formatDate(date, "short")}</span> : null}
      {age !== null ? <span className="block">age {age}</span> : null}
    </span>
  );
}

/** Birth or death as recorded on the person rather than as a fact. */
function TimelineAnchor({
  title,
  date,
  age,
  dotClass,
}: {
  title: string;
  date: string;
  age: string | null;
  dotClass: string;
}) {
  return (
    <li className="relative flex gap-3 pl-7.5 py-1.5">
      <TimelineDot className={dotClass} />
      <TimelineDate date={date} age={age} />
      <p className="text-sm font-medium text-ink">{title}</p>
    </li>
  );
}

/** Imported records run "Label: value; Label: value" together; give each a line. */
function splitDetails(value: string): string {
  return value.replace(/;\s+(?=[A-Z][^:;]*:\s)/g, "\n");
}

function TimelineFact({
  fact,
  birthDate,
  selected,
  sources,
  onSelect,
  onEdit,
  onDelete,
}: {
  fact: FactWithNotes;
  birthDate: string | null;
  selected: boolean;
  sources: ReactNode;
  onSelect: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const age = fact.type === "birth" ? null : ageAtEvent(birthDate, fact.date);
  const sourceCount = fact.notes.length;
  // Imported facts often carry the place as their value too.
  const place =
    fact.place && !fact.value.includes(fact.place) ? fact.place : null;
  const remarks = [
    gradeLabel[fact.confidence],
    fact.created_by === "agent" ? "added by agent" : null,
    sourceCount > 0
      ? `${sourceCount} source${sourceCount === 1 ? "" : "s"}`
      : null,
  ];
  /** Sources opening or closing further up must not move the fact just pressed. */
  function selectInPlace({ currentTarget }: MouseEvent<HTMLButtonElement>) {
    const { top } = currentTarget.getBoundingClientRect();
    flushSync(onSelect);
    window.scrollBy(0, currentTarget.getBoundingClientRect().top - top);
  }
  const actionClass =
    "flex h-6 w-6 items-center justify-center rounded text-ink-faint transition-colors cursor-pointer";
  return (
    <li className="group relative pl-5">
      <TimelineDot
        className={
          selected ? "border-leaf bg-leaf" : "border-ink-faint bg-surface"
        }
      />
      <div
        className={cn(
          "flex items-start rounded-lg transition-colors",
          selected ? "bg-leaf-wash" : "hover:bg-hover",
        )}
      >
        <button
          type="button"
          onClick={selectInPlace}
          aria-pressed={selected}
          className="flex min-w-0 flex-1 gap-3 py-1.5 pl-2.5 text-left cursor-pointer [overflow-wrap:anywhere]"
        >
          <TimelineDate date={fact.date} age={age} />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium text-ink">
              {formatFactType(fact.type)}
            </span>
            <span className="block whitespace-pre-line text-sm text-ink-soft">
              {splitDetails(fact.value)}
            </span>
            {place ? (
              <span className="mt-0.5 block text-xs leading-5 text-ink-muted">
                {place}
              </span>
            ) : null}
            <Remarks className="mt-0.5" items={remarks} />
          </span>
        </button>

        <div className="flex shrink-0 gap-0.5 p-1.5 reveal-on-hover">
          <button
            type="button"
            onClick={onEdit}
            className={cn(actionClass, "hover:bg-surface hover:text-leaf")}
            title="Edit fact"
          >
            <Pencil className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={onDelete}
            className={cn(
              actionClass,
              "hover:bg-danger-wash hover:text-danger",
            )}
            title="Delete fact"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      </div>
      {selected ? (
        <div className="pt-4 pb-6 pl-2.5 lg:hidden">{sources}</div>
      ) : null}
    </li>
  );
}

export function ProfileTimelineColumn({
  person,
  facts,
  selectedFactId,
  sources,
  onSelectFact,
  onAddFact,
  onEditFact,
}: {
  person: Person;
  facts: FactWithNotes[];
  selectedFactId: number | null;
  /** The selected fact's sources, shown under it where there is no room beside. */
  sources: ReactNode;
  onSelectFact: (factId: number | null) => void;
  onAddFact: () => void;
  onEditFact: (fact: FactWithNotes) => void;
}) {
  const removal = useUndoableRemoval();
  const { items, more } = useLazyItems(facts);

  const deleteFact = (fact: FactWithNotes) => {
    onSelectFact(null);
    removal.mutate({
      message: `Deleted ${formatFactType(fact.type).toLowerCase()} fact`,
      remove: () => api.deleteFact(fact.id),
      restore: () =>
        api.addFact(person.id, {
          type: fact.type,
          value: fact.value,
          date: fact.date,
          place: fact.place,
          confidence: fact.confidence,
          created_by: fact.created_by,
          note_ids: fact.notes.map((n) => n.id),
        }),
    });
  };

  // A fact with the same date already tells it; a differing date still shows.
  const told = (type: "birth" | "death", date: string) =>
    facts.some((fact) => fact.type === type && fact.date === date);

  const isEmpty =
    facts.length === 0 && !person.birth_date && !person.death_date;

  return (
    <ProfileSection
      title="Facts"
      action={<AddButton label="Add fact" onClick={onAddFact} />}
    >
      {isEmpty ? (
        <p className="text-xs text-ink-subtle">No facts yet.</p>
      ) : (
        <ol className="relative space-y-2 before:absolute before:left-1.5 before:top-3 before:bottom-3 before:w-0.5 before:bg-line-strong">
          {person.birth_date && !told("birth", person.birth_date) ? (
            <TimelineAnchor
              title="Birth"
              date={person.birth_date}
              age={null}
              dotClass="border-leaf bg-leaf-wash"
            />
          ) : null}
          {items.map((fact) => (
            <TimelineFact
              key={fact.id}
              fact={fact}
              birthDate={person.birth_date}
              selected={selectedFactId === fact.id}
              sources={sources}
              onSelect={() =>
                onSelectFact(selectedFactId === fact.id ? null : fact.id)
              }
              onEdit={() => onEditFact(fact)}
              onDelete={() => deleteFact(fact)}
            />
          ))}
          {!more.hasMore &&
          person.death_date &&
          !told("death", person.death_date) ? (
            <TimelineAnchor
              title="Death"
              date={person.death_date}
              age={ageAtEvent(person.birth_date, person.death_date)}
              dotClass="border-ink-muted bg-line"
            />
          ) : null}
        </ol>
      )}
      <LoadMore more={more} />
    </ProfileSection>
  );
}
