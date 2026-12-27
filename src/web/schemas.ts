import { z } from "zod";
import { CONFIDENCES, GRADES, NOTE_CATEGORIES } from "../shared/types";

/** Shapes of API input. The domain layer still checks what the values mean. */
const text = z.string().nullish();
export const idSchema = z.coerce.number().int().positive();

const parentType = z.enum(["unspecified", "biological", "adoptive", "step"]);
const partnershipType = z.enum(["married", "partner", "divorced"]);
const confidence = z.enum(CONFIDENCES);
const noteCategory = z.enum(NOTE_CATEGORIES);
const noteKind = z.enum(["hearsay", "lead", "evidence"]);
const noteStatus = z.enum(["inbox", "researching", "processed", "disproved"]);

/** Form fields repeat per value, so a single value arrives as a bare string. */
const idList = z.preprocess(
  (v) => (v === undefined || Array.isArray(v) ? v : [v]),
  z.array(idSchema).optional(),
);

export const createPersonSchema = z.object({
  first_name: z.string(),
  last_name: text,
  birth_date: text,
  death_date: text,
  bio: text,
  gender: text,
});
export const updatePersonSchema = createPersonSchema.partial();

export const selfSchema = z.object({ person_id: idSchema.nullable() });

export const addRelativeSchema = z.object({
  relation: z.enum(["parent", "child", "partner", "sibling"]),
  person_id: idSchema.optional(),
  person: createPersonSchema.optional(),
  parent_type: parentType.optional(),
  partnership_type: partnershipType.optional(),
  start_date: text,
  end_date: text,
  other_parent_id: idSchema.nullish(),
  same_parents: z.boolean().optional(),
});

export const relationshipNoteSchema = z.object({
  person_id: idSchema,
  relative_id: idSchema,
  relation: z.enum(["parent", "child", "partner", "sibling"]),
  note_id: idSchema,
  explanation: text,
});

export const changeParentTypeSchema = z.object({
  expected: parentType,
  type: parentType,
});

const partnershipDetails = z.object({
  type: partnershipType,
  start_date: z.string().nullable(),
  end_date: z.string().nullable(),
});
export const updatePartnershipSchema = partnershipDetails.extend({
  expected: partnershipDetails,
});

export const addParentSchema = z.object({
  parent_id: idSchema,
  type: parentType.optional(),
});
export const addChildSchema = z.object({
  child_id: idSchema,
  type: parentType.optional(),
});
export const addPartnerSchema = z.object({
  partner_id: idSchema,
  type: partnershipType.optional(),
  start_date: text,
  end_date: text,
});

export const addFactSchema = z.object({
  type: z.string(),
  value: z.string(),
  date: text,
  place: text,
  confidence: confidence.optional(),
  created_by: z.enum(["user", "agent"]).optional(),
  note_ids: idList,
});
export const updateFactSchema = z
  .object({
    type: z.string(),
    value: z.string(),
    date: z.string().nullable(),
    place: z.string().nullable(),
    confidence,
  })
  .partial();
export const linkNoteSchema = z.object({ note_id: idSchema });

/** Ids in one query parameter, as "1,2,3". */
const idsParam = z
  .string()
  .transform((value) => value.split(",").filter(Boolean))
  .pipe(z.array(idSchema))
  .optional();

export const pageSchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().nonnegative().default(0),
});

export const peopleQuerySchema = pageSchema.extend({
  q: z.string().optional(),
  sort: z.enum(["name", "birth", "facts"]).optional(),
  ids: idsParam,
  exclude: idsParam,
});

export const noteFilterSchema = z.object({
  status: noteStatus.optional(),
  kind: noteKind.optional(),
  category: noteCategory.optional(),
  person_id: idSchema.optional(),
  has_attachment: z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .optional(),
  contains: z.string().optional(),
  q: z.string().optional(),
  exclude: idsParam,
});
export const addNoteSchema = z.object({
  title: text,
  body: z.string(),
  source: text,
  kind: noteKind.optional(),
  category: noteCategory.nullish(),
  status: noteStatus.optional(),
  person_ids: idList,
});
export const updateNoteSchema = z
  .object({
    title: z.string().nullable(),
    body: z.string(),
    source: z.string().nullable(),
    kind: noteKind,
    category: z
      .union([noteCategory, z.literal("").transform(() => null)])
      .nullable(),
    status: noteStatus,
  })
  .partial();
export const tagPersonSchema = z.object({ person_id: idSchema });

export const rejectSchema = z.object({ reason: text });

export const approveSchema = z.object({
  confidence: z.enum(GRADES).optional(),
});
export const importSchema = z.object({
  mode: z.enum(["merge", "replace"]).default("merge"),
  dry_run: z.enum(["true", "false"]).default("false"),
});

export const locationSchema = z.object({
  place: z.string().trim().min(1),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});
