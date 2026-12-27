import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import { formatDate } from "../../shared/dates";
import { type AtlasEvent, gradeLabel } from "../../shared/types";
import { api } from "../api";
import { Button, Input, LoadError, Select } from "../components/ui/primitives";
import { base } from "../lib/base";

function decade(e: AtlasEvent) {
  const year = e.date?.match(/\d{4}/)?.[0];
  return year ? year.slice(0, 3) + "0s" : "Undated";
}

function LocationForm({ place }: { place: string }) {
  const save = useMutation({ mutationFn: api.locate });
  return (
    <form
      className="flex flex-wrap items-end gap-3 py-4 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        save.mutate({
          place,
          latitude: Number(data.get("latitude")),
          longitude: Number(data.get("longitude")),
        });
      }}
    >
      <label htmlFor="latitude">
        Latitude
        <Input
          id="latitude"
          name="latitude"
          type="number"
          min="-90"
          max="90"
          step="any"
          required
        />
      </label>
      <label htmlFor="longitude">
        Longitude
        <Input
          id="longitude"
          name="longitude"
          type="number"
          min="-180"
          max="180"
          step="any"
          required
        />
      </label>
      <Button type="submit" disabled={save.isPending}>
        Map this place
      </Button>
    </form>
  );
}

export function AtlasPage() {
  const {
    data = [],
    error,
    refetch,
    isPending,
  } = useQuery({ queryKey: ["atlas"], queryFn: api.atlas });
  const [era, setEra] = useState("");
  const [place, setPlace] = useState("");
  const [query, setQuery] = useState("");
  const matches = data.filter(
    (e) =>
      (!era || decade(e) === era) &&
      [e.name, e.place, e.type]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const places = Map.groupBy(
    matches.filter((e) => e.place),
    (e) => e.place as string,
  );
  const rows = place ? (places.get(place) ?? []) : matches;
  if (error) return <LoadError error={error} onRetry={refetch} />;
  return (
    <main className="mx-auto max-w-6xl px-5 py-8 text-ink">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-serif text-4xl tracking-tight">Family atlas</h1>
        <div className="flex flex-wrap gap-2">
          <Input
            aria-label="Search events"
            placeholder="Name, place or event"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPlace("");
            }}
          />
          <Select
            aria-label="Decade"
            value={era}
            onChange={(e) => {
              setEra(e.target.value);
              setPlace("");
            }}
          >
            <option value="">All decades</option>
            {[...new Set(data.map(decade))].sort().map((d) => (
              <option key={d}>{d}</option>
            ))}
          </Select>
        </div>
      </header>
      <div className="grid gap-7 lg:grid-cols-[1.35fr_1fr]">
        <section>
          <div
            className="relative aspect-[2/1] rounded-xl border border-line bg-cover"
            style={{ backgroundImage: `url(${base}/world.svg)` }}
          >
            {[...places].map(([label, events]) => {
              const { latitude, longitude } = events[0];
              if (latitude === null || longitude === null) return null;
              const size = 10 + Math.min(25, Math.sqrt(events.length) * 3);
              return (
                <button
                  key={label}
                  type="button"
                  title={label + " · " + events.length}
                  aria-label={label}
                  aria-pressed={label === place}
                  onClick={() => setPlace(label === place ? "" : label)}
                  className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-leaf-fill/75 shadow-sm hover:z-10 hover:bg-amber-700 aria-pressed:z-10 aria-pressed:bg-amber-700"
                  style={{
                    left: (longitude + 180) / 3.6 + "%",
                    top: (90 - latitude) / 1.8 + "%",
                    height: size,
                    width: size,
                  }}
                />
              );
            })}
          </div>
          <p className="mt-2 text-xs text-ink-muted">
            Natural Earth · Larger circles indicate more records. Locations can
            be approximate.
          </p>
          <div className="mt-5">
            <Select
              aria-label="Filter by place"
              value={place}
              onChange={(e) => setPlace(e.target.value)}
            >
              <option value="">All places</option>
              {[...places.keys()].sort().map((p) => (
                <option key={p} value={p}>
                  {p} ({places.get(p)?.length})
                </option>
              ))}
            </Select>
          </div>
          {place && rows[0]?.latitude === null && (
            <LocationForm key={place} place={place} />
          )}
        </section>
        <section>
          <h2 className="mb-3 font-serif text-2xl">Timeline · {rows.length}</h2>
          <div className="max-h-[65vh] overflow-auto">
            {isPending && "Loading events…"}
            {!isPending && !rows.length && (
              <p>
                {" "}
                No matching events. Add a dated fact or a place to a profile.
              </p>
            )}
            {rows.map((e) => (
              <article key={e.id} className="border-t border-line py-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-leaf-dark">
                  {e.date ? formatDate(e.date) : "Undated"} ·{" "}
                  {gradeLabel[e.confidence]}
                </p>
                <Link
                  className="font-serif text-xl hover:underline"
                  to={"/people/" + e.slug}
                >
                  {e.name}
                </Link>
                <p className="text-sm text-ink-muted">
                  <span className="capitalize">{e.type}</span>
                  {e.place && " · " + e.place}
                </p>
              </article>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
