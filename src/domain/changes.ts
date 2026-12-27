import { z } from "zod";
import { getDb } from "../db/database";
import type { TreeChange } from "../shared/types";
import { createPerson, editPersonDetails } from "./people";
import {
  changeParentType,
  changePartnershipType,
  removeAgentLink,
} from "./relationships";
import { addRelative } from "./relatives";

const id = z.number().int().positive();
const text = z.string().nullish();
const date = text.describe(
  "YYYY, YYYY-MM or YYYY-MM-DD, or 'about 1890' when approximate",
);
const details = {
  last_name: text,
  birth_date: date,
  death_date: date,
  bio: text,
  gender: z.enum(["male", "female", "other"]).nullish(),
};
const newPerson = z.object({ first_name: z.string().min(1), ...details });

const parentType = z.enum(["unspecified", "biological", "adoptive", "step"]);
const partnershipType = z.enum(["married", "partner", "divorced"]);
const personEdit = z
  .object({
    person_id: id,
    ...details,
    first_name: z.string().trim().min(1).optional(),
    expected: z
      .object({
        first_name: z.string().optional(),
        last_name: text,
        gender: details.gender,
        bio: text,
      })
      .strict()
      .optional(),
  })
  .strict();

const linkTypes = z
  .object({
    parent_type: parentType.optional(),
    partnership_type: partnershipType.optional(),
  })
  .strict();
const relationshipEdit = linkTypes.extend({
  person_id: id,
  relative_id: id,
  relation: z
    .enum(["parent", "child", "partner"])
    .describe("What the relative is to the person"),
  expected: linkTypes,
});

function editPerson({
  person_id,
  expected,
  ...input
}: z.infer<typeof personEdit>) {
  return editPersonDetails(person_id, input, expected);
}

function editRelationship(edit: z.infer<typeof relationshipEdit>) {
  const {
    person_id,
    relative_id,
    relation,
    expected,
    parent_type,
    partnership_type,
  } = edit;
  if (relation === "partner") {
    if (
      !partnership_type ||
      !expected.partnership_type ||
      parent_type ||
      expected.parent_type
    )
      throw new Error(
        "Supply only partnership_type and expected.partnership_type for partners.",
      );
    return changePartnershipType(
      person_id,
      relative_id,
      expected.partnership_type,
      partnership_type,
    );
  }
  if (
    !parent_type ||
    !expected.parent_type ||
    partnership_type ||
    expected.partnership_type
  )
    throw new Error(
      "Supply only parent_type and expected.parent_type for parents or children.",
    );
  const parent = relation === "parent" ? relative_id : person_id;
  const child = relation === "child" ? relative_id : person_id;
  return changeParentType(parent, child, expected.parent_type, parent_type);
}

function applyEdits<T, R>(updates: T[], edit: (input: T) => R) {
  return getDb()
    .transaction(() => updates.map(edit))
    .immediate();
}

export const changeTools = new Map<
  string,
  {
    description: string;
    schema: z.AnyZodObject;
    run: (data: unknown) => unknown;
  }
>();
function registerTypedTool<T extends z.AnyZodObject>(
  name: string,
  description: string,
  input: T,
  apply: (data: z.infer<T>) => unknown,
) {
  changeTools.set(name, {
    description,
    schema: input.extend({
      review_reason: z.string().trim().min(1).max(4000).optional(),
    }),
    run: (data) => apply(input.parse(data)),
  });
}
registerTypedTool(
  "create_person",
  "Add a person who is not linked to anyone yet. Use add_relative when you know how they are related.",
  newPerson,
  (input) => createPerson({ ...input, created_by: "agent" }),
);

registerTypedTool(
  "update_person",
  "Fill blanks or correct names, gender or bio with owner approval. Supply exact current values in expected for each replacement. Null or blank does not clear fields. Propose date corrections with propose_fact.",
  personEdit,
  (edit) => applyEdits([edit], editPerson)[0],
);

registerTypedTool(
  "update_relationship",
  "Change an existing link in place with owner approval. Give parent_type for parent/child or partnership_type for partner, and the same key in expected with its current value.",
  relationshipEdit,
  (edit) => applyEdits([edit], editRelationship)[0],
);

registerTypedTool(
  "bulk_update_people",
  "Apply 1–100 update_person edits atomically. Back up first. Each replacement needs its previous value in expected.",
  z.object({ updates: z.array(personEdit).min(1).max(100) }).strict(),
  ({ updates }) => applyEdits(updates, editPerson),
);

registerTypedTool(
  "bulk_update_relationships",
  "Apply 1–100 update_relationship edits atomically. Back up first. Each edit requires the previous type in expected.",
  z.object({ updates: z.array(relationshipEdit).min(1).max(100) }).strict(),
  ({ updates }) => applyEdits(updates, editRelationship),
);

registerTypedTool(
  "add_relative",
  "Link a relative to a person, either someone in the tree (relative_id) or someone new (new_person). A sibling is linked directly, without adding any parents, unless you set same_parents.",
  z.object({
    person_id: id,
    relation: z
      .enum(["parent", "child", "partner", "sibling"])
      .describe("What the relative is to the person"),
    relative_id: id.optional().describe("Someone already in the tree"),
    new_person: newPerson.optional(),
    parent_type: parentType
      .optional()
      .describe(
        "For a parent or child; biological by default. Use unspecified when the source leaves it unclear.",
      ),
    other_parent_id: id
      .optional()
      .describe("For a child: the second parent to link as well"),
    same_parents: z
      .boolean()
      .optional()
      .describe(
        "For a sibling: link them to all of the person's parents instead of directly. Only when the evidence says they share them.",
      ),
    partnership_type: partnershipType
      .optional()
      .describe(
        "For a partner; married by default. For divorced, end_date is the date of the divorce.",
      ),
    start_date: date,
    end_date: date,
  }),
  ({ relative_id, new_person, person_id, ...input }) => {
    if ((relative_id === undefined) === (new_person === undefined)) {
      throw new Error("Give either relative_id or new_person.");
    }
    return addRelative(
      person_id,
      { ...input, person_id: relative_id, person: new_person },
      "agent",
    );
  },
);

registerTypedTool(
  "remove_relationship",
  "Remove a link that an agent added. Both people stay in the tree. Removing a direct sibling link does not affect any shared parents.",
  z.object({
    person_id: id,
    relative_id: id,
    relation: z
      .enum(["parent", "child", "partner", "sibling"])
      .describe("What the relative is to the person"),
  }),
  ({ person_id, relative_id, relation }) => {
    removeAgentLink(person_id, relative_id, relation);
    return { ok: true };
  },
);

function execute(operation: string, payload: string) {
  const tool = changeTools.get(operation);
  if (!tool) throw new Error("Unknown change");
  return tool.run(JSON.parse(payload));
}

export function proposeChange(
  operation: string,
  { review_reason, ...data }: Record<string, unknown>,
) {
  const db = getDb();
  const payload = JSON.stringify(data);
  return db
    .transaction(() => {
      // Exercise the same validation and constraints as approval without keeping edits.
      db.exec("SAVEPOINT preview");
      try {
        execute(operation, payload);
      } finally {
        db.exec("ROLLBACK TO preview; RELEASE preview");
      }
      const result = db.run(
        "INSERT INTO tree_changes(operation,payload,reason) VALUES(?,?,?)",
        [
          operation,
          payload,
          typeof review_reason === "string" ? review_reason : null,
        ],
      );
      return { proposal_id: Number(result.lastInsertRowid), status: "pending" };
    })
    .immediate();
}

export function pendingChanges(): TreeChange[] {
  return getDb()
    .query<TreeChange, []>(
      "SELECT id,operation,payload,reason FROM tree_changes WHERE status='pending' ORDER BY id",
    )
    .all();
}

export function decideChange(id: number, approve: boolean) {
  const db = getDb();
  return db
    .transaction(() => {
      const row = db
        .query<TreeChange, [string, number]>(
          "UPDATE tree_changes SET status=? WHERE id=? AND status='pending' RETURNING *",
        )
        .get(approve ? "approved" : "rejected", id);
      if (!row) throw new Error("This change is no longer pending");
      return approve ? execute(row.operation, row.payload) : { ok: true };
    })
    .immediate();
}
