import { html } from "hono/html";
import { getDb } from "../db/database";

// The family reader never loads private notes, photos, addresses or the owner API.
// A date typed on a person (including a GEDCOM import) is not a reviewed death.
export function familyPage() {
  const rows = getDb()
    .query<{ name: string; birth: string | null; death: string | null }, []>(`
    SELECT TRIM(p.first_name || ' ' || COALESCE(p.last_name,'')) name,
      (SELECT max(date) FROM facts WHERE person_id=p.id AND type='birth' AND confidence='verified_primary' AND date=p.birth_date) birth,
      (SELECT max(date) FROM facts WHERE person_id=p.id AND type='death' AND confidence='verified_primary' AND date=p.death_date) death
    FROM people p ORDER BY p.last_name COLLATE NOCASE,p.first_name COLLATE NOCASE`)
    .all();
  return html`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Family directory · Kin</title>
  <style>body{margin:3rem auto;max-width:65rem;padding:0 1rem;background:#f9f8f2;color:#17382f;font:1rem system-ui}h1{font:2.6rem Georgia}ul{columns:17rem;list-style:none;padding:0;column-gap:2rem}li{break-inside:avoid;border-top:1px solid #ced9d1;padding:.8rem 0}small{display:block;color:#4c675d;margin-top:.35rem}</style>
  </head><body><main><h1>Family directory</h1><p>${rows.length} profiles · Dates appear only after primary record review.</p>
  <ul>${rows.map(({ name, birth, death }) => {
    const show =
      death &&
      /^\d{4}(-\d{2}){0,2}$/.test(death) &&
      death <= new Date().toISOString().slice(0, 10);
    return html`<li>${name}${show ? html`<small>${birth ? "Born " + birth + " · " : ""}Died ${death}</small>` : ""}</li>`;
  })}</ul></main></body></html>`;
}
