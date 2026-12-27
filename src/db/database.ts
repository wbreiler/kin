import { Database } from "bun:sqlite";
import { mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { backfillSlugs } from "./personSlugs";

// Anchored to the project, as MCP clients start Kin from any folder.
const DATA_DIR = process.env.KIN_DATA_DIR
  ? resolve(process.env.KIN_DATA_DIR)
  : resolve(import.meta.dir, "../../data");
export const UPLOADS_DIR = join(DATA_DIR, "uploads");
const DB_PATH = join(DATA_DIR, "family.db");

let dbInstance: Database | null = null;

export function ensureDataDirs(): void {
  mkdirSync(DATA_DIR, { recursive: true });
  mkdirSync(UPLOADS_DIR, { recursive: true });
}

/** Features that were tried and removed: note redirects, undoing rejections, evidence labels. */
function dropUnusedTables(db: Database): void {
  db.exec(`DROP TABLE IF EXISTS note_redirects;
           DROP TABLE IF EXISTS rejected_proposals;`);
  const hasQualifier = db
    .query(
      "SELECT 1 FROM pragma_table_info('relationship_notes') WHERE name = 'qualifier'",
    )
    .get();
  if (hasQualifier)
    db.exec("ALTER TABLE relationship_notes DROP COLUMN qualifier;");
}

/**
 * Notes used to hold one file themselves. Several could share a file, so it is
 * unique per note rather than overall.
 */
function moveNoteFiles(db: Database): void {
  db.exec(`CREATE TABLE attachments_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      note_id INTEGER NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
      file_path TEXT NOT NULL,
      original_name TEXT NOT NULL,
      UNIQUE (note_id, file_path)
    );`);
  const hasTable = db
    .query("SELECT 1 FROM sqlite_master WHERE name = 'attachments'")
    .get();
  if (hasTable)
    db.exec(`INSERT INTO attachments_new (id, note_id, file_path, original_name)
               SELECT id, note_id, file_path, original_name FROM attachments;
             DROP TABLE attachments;`);
  db.exec(`INSERT OR IGNORE INTO attachments_new (note_id, file_path, original_name)
      SELECT id, file_path,
        COALESCE((SELECT original_name FROM attachments_new a WHERE a.file_path = n.file_path), file_path)
      FROM notes n WHERE file_path IS NOT NULL AND file_path != '' ORDER BY id;
    ALTER TABLE attachments_new RENAME TO attachments;
    DROP VIEW IF EXISTS v_research_inbox;
    ALTER TABLE notes DROP COLUMN file_path;`);
}

function runMigrations(db: Database): void {
  const columns = db
    .query<{ name: string }, []>(`PRAGMA table_info(people)`)
    .all();
  if (columns.length === 0) return;

  let recreateView = false;
  if (!columns.some((c) => c.name === "external_id")) {
    db.exec(`ALTER TABLE people ADD COLUMN external_id TEXT;`);
    recreateView = true;
  }
  if (!columns.some((c) => c.name === "gender")) {
    db.exec(`ALTER TABLE people ADD COLUMN gender TEXT;`);
    recreateView = true;
  }
  if (!columns.some((c) => c.name === "slug")) {
    db.exec("ALTER TABLE people ADD COLUMN slug TEXT");
    recreateView = true;
  }
  if (recreateView) {
    db.exec(`DROP VIEW IF EXISTS v_person_profile;`);
  }

  const noteColumns = db
    .query<{ name: string }, []>("PRAGMA table_info(notes)")
    .all();
  if (noteColumns.length && !noteColumns.some((c) => c.name === "category")) {
    db.exec(`ALTER TABLE notes ADD COLUMN category TEXT CHECK (category IN ('source', 'memory', 'research', 'story'));
             DROP VIEW IF EXISTS v_research_inbox;`);
  }

  dropUnusedTables(db);
  if (noteColumns.some((c) => c.name === "file_path")) moveNoteFiles(db);

  db.transaction(() => {
    // SQLite cannot alter a CHECK constraint or column default in place.
    const parentTable = db
      .query<{ sql: string }, []>(
        "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'parent_child'",
      )
      .get();
    if (!parentTable || parentTable.sql.includes("'unspecified'")) return;
    const author = db
      .query<{ name: string }, []>("PRAGMA table_info(parent_child)")
      .all()
      .some((c) => c.name === "created_by")
      ? "created_by"
      : "'user'";
    db.exec(`CREATE TABLE parent_child_new (
      parent_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
      child_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
      type TEXT DEFAULT 'biological' CHECK (type IN ('unspecified', 'biological', 'adoptive', 'step')),
      created_by TEXT DEFAULT 'user' CHECK (created_by IN ('user', 'agent')),
      PRIMARY KEY (parent_id, child_id),
      CHECK (parent_id != child_id)
    );
    INSERT INTO parent_child_new SELECT parent_id, child_id, type, ${author} FROM parent_child;
    DROP TABLE parent_child;
    ALTER TABLE parent_child_new RENAME TO parent_child;`);
  }).immediate();

  const partnershipColumns = db
    .query<{ name: string }, []>(`PRAGMA table_info(partnerships)`)
    .all();
  if (
    partnershipColumns.length > 0 &&
    !partnershipColumns.some((c) => c.name === "created_by")
  ) {
    db.exec(
      `ALTER TABLE partnerships ADD COLUMN created_by TEXT DEFAULT 'user' CHECK (created_by IN ('user', 'agent'));`,
    );
  }
  allowDivorced(db);
}

/** SQLite cannot alter a CHECK constraint in place, so the table is rebuilt. */
function allowDivorced(db: Database): void {
  const table = db
    .query<{ sql: string }, []>(
      "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'partnerships'",
    )
    .get();
  if (!table?.sql.includes("IN ('married', 'partner')")) return;
  db.exec(`CREATE TABLE partnerships_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      person_a_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
      person_b_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
      type TEXT DEFAULT 'married' CHECK (type IN ('married', 'partner', 'divorced')),
      start_date TEXT,
      end_date TEXT,
      created_by TEXT DEFAULT 'user' CHECK (created_by IN ('user', 'agent')),
      CHECK (person_a_id < person_b_id)
    );
    INSERT INTO partnerships_new (id, person_a_id, person_b_id, type, start_date, end_date, created_by)
      SELECT id, person_a_id, person_b_id, type, start_date, end_date, created_by FROM partnerships;
    DROP TABLE partnerships;
    ALTER TABLE partnerships_new RENAME TO partnerships;`);
}

export function getDb(): Database {
  if (dbInstance) return dbInstance;

  ensureDataDirs();
  const db = new Database(DB_PATH, { create: true });
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA synchronous = NORMAL;");
  db.exec("PRAGMA busy_timeout = 5000;");
  // Off while migrating: dropping a rebuilt table would otherwise delete the
  // evidence linked to its rows. It cannot be changed inside the transaction.
  db.exec("PRAGMA foreign_keys = OFF;");

  const schemaPath =
    process.env.KIN_SCHEMA_PATH || join(import.meta.dir, "schema.sql");
  const schemaSql = readFileSync(schemaPath, "utf8");
  db.transaction(() => {
    runMigrations(db);
    const facts = db
      .query<{ sql: string }, []>(
        "SELECT sql FROM sqlite_master WHERE name='facts'",
      )
      .get();
    if (facts && !facts.sql.includes("'verified_primary'")) {
      const ddl = schemaSql.match(
        /CREATE TABLE IF NOT EXISTS facts [^;]+;/,
      )?.[0];
      if (!ddl) throw new Error("Missing facts schema");
      db.exec(
        "DROP VIEW IF EXISTS v_person_profile;" +
          ddl.replace("facts (", "facts_new (") +
          "INSERT INTO facts_new(id,person_id,type,value,date,place,confidence,created_by) SELECT id,person_id,type,value,date,place,confidence,created_by FROM facts; DROP TABLE facts; ALTER TABLE facts_new RENAME TO facts;",
      );
    }
    const hadIndex = db
      .query("SELECT 1 FROM sqlite_master WHERE name = 'notes_fts'")
      .get();
    db.exec(schemaSql);
    // Older notes must be indexed before an UPDATE trigger can remove their old tokens.
    if (!hadIndex)
      db.exec("INSERT INTO notes_fts(notes_fts) VALUES('rebuild')");
    backfillSlugs(db);
  }).immediate();
  db.exec("PRAGMA foreign_keys = ON;");

  dbInstance = db;
  return db;
}
