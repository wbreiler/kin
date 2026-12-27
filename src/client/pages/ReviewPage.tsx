import { useMutation, useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { HintCard } from "../components/HintCard";
import { LoadMore } from "../components/ui/LoadMore";
import { Button, LoadError } from "../components/ui/primitives";
import { usePagedList } from "../lib/lazyList";

function fields(
  data: Record<string, unknown>,
  names: Map<number, string>,
  prefix = "",
): string[] {
  return Object.entries(data).flatMap(([key, value]): string[] => {
    if (value && typeof value === "object")
      return fields(
        value as Record<string, unknown>,
        names,
        prefix + key.replaceAll("_", " ") + " / ",
      );
    const label = key.replace(/_id$/, "").replaceAll("_", " ");
    const shown =
      typeof value === "number" && key.endsWith("_id")
        ? (names.get(value) ?? "#" + value)
        : String(value ?? "—");
    return [prefix + label + " · " + shown];
  });
}
export function ReviewPage() {
  const changes = useQuery({
    queryKey: ["review", "changes"],
    queryFn: api.getChanges,
  });
  const tree = useQuery({
    queryKey: ["tree"],
    queryFn: api.getTree,
    enabled: !!changes.data?.length,
  });
  const decide = useMutation({
    mutationFn: ({
      id,
      action,
    }: {
      id: number;
      action: "approve" | "reject";
    }) => api.decideChange(id, action),
  });
  const { items, page, isPending, error, refetch, more } = usePagedList({
    queryKey: ["review", "list"],
    fetchPage: api.getReview,
    idOf: (item) => item.fact_id,
  });

  const total = (page?.total ?? 0) + (changes.data?.length ?? 0);
  const names = new Map(
    tree.data?.people.map((p) => [
      p.id,
      [p.first_name, p.last_name, "#" + p.id].filter(Boolean).join(" "),
    ]),
  );
  return (
    <>
      <div className="border-b border-line bg-page">
        <h1 className="mx-auto flex max-w-4xl items-center gap-2.5 px-4 py-6 text-2xl font-bold tracking-tight text-ink sm:px-6">
          Hints
          {total ? (
            <span className="text-sm font-normal tracking-normal tabular-nums text-ink-subtle">
              {total}
            </span>
          ) : null}
        </h1>
      </div>

      <main className="mx-auto max-w-4xl px-4 pt-6 sm:px-6">
        {changes.error && (
          <LoadError error={changes.error} onRetry={changes.refetch} />
        )}
        {changes.data?.map((change) => (
          <article
            className="mb-5 rounded-xl border border-line p-5"
            key={change.id}
          >
            <h2 className="font-semibold capitalize">
              {change.operation.replaceAll("_", " ")}
            </h2>
            <p className="my-2 text-sm text-ink-muted">
              {change.reason ?? "No explanation supplied"}
            </p>
            <pre className="mb-4 max-h-72 overflow-auto whitespace-pre-wrap break-words text-sm">
              {fields(JSON.parse(change.payload), names).join("\n")}
            </pre>
            <div className="flex gap-2">
              {(["approve", "reject"] as const).map((action) => (
                <Button
                  key={action}
                  variant={action === "approve" ? "primary" : "danger"}
                  disabled={decide.isPending}
                  onClick={() => decide.mutate({ id: change.id, action })}
                >
                  {action === "approve" ? "Approve change" : "Reject"}
                </Button>
              ))}
            </div>
          </article>
        ))}
        {isPending ? (
          <p className="py-12 text-center text-sm text-ink-subtle">
            Loading hints...
          </p>
        ) : error && !page ? (
          <LoadError error={error} onRetry={refetch} />
        ) : items.length === 0 ? (
          <p className="py-12 text-center text-sm text-ink-muted">
            {total ? "No pending fact hints." : "No pending hints."}
          </p>
        ) : (
          <div className="divide-y divide-line-soft">
            {items.map((item) => (
              <HintCard
                key={item.fact_id}
                factId={item.fact_id}
                fact={item}
                notes={item.notes}
                vitals={item}
                person={{ slug: item.person_slug, name: item.person_name }}
                flat
              />
            ))}
            <LoadMore more={more} />
          </div>
        )}
      </main>
    </>
  );
}
