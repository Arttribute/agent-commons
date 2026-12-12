import { z } from "zod";
import { cohortSchema, showcaseSchema } from "./course-cohorts";
import { eventConfigSchema, slugSchema } from "./registration-policy";

const httpsUrl = z
  .string()
  .url()
  .max(2000)
  .refine((v) => {
    const u = new URL(v);
    return u.protocol === "https:" && !u.username && !u.password;
  }, "Use an HTTPS URL without credentials");
const text = (max: number) => z.string().trim().max(max);
const details = z
  .object({
    title: text(120).min(2).optional(),
    tagline: text(240).optional(),
    description: text(600).optional(),
    longDescription: text(100_000).optional(),
    duration: text(120).optional(),
    tags: z.array(text(60)).max(30).optional(),
    imageUrl: httpsUrl.optional(),
    bannerImageUrl: httpsUrl.optional(),
    previewImageUrl: httpsUrl.optional(),
  })
  .strict();
export const programmeChangeSchema = z.discriminatedUnion("operation", [
  z
    .object({
      operation: z.literal("cohort"),
      action: z.enum(["create", "update"]),
      cohort: cohortSchema,
    })
    .strict(),
  z
    .object({
      operation: z.literal("feature_cohort"),
      cohortId: text(64).min(3),
    })
    .strict(),
  z.object({ operation: z.literal("details"), patch: details }).strict(),
  z
    .object({
      operation: z.literal("registration"),
      patch: eventConfigSchema
        .innerType()
        .pick({
          registrationHeading: true,
          maxPerOrder: true,
          participantLabel: true,
          participantPlural: true,
          contactLabel: true,
          eyebrow: true,
          fields: true,
          agreementText: true,
          supportEmail: true,
          supportPhone: true,
          pageSlug: true,
          theme: true,
        })
        .partial()
        .strict(),
    })
    .strict(),
  z
    .object({
      operation: z.literal("discount"),
      cohortId: text(64).optional(),
      code: z
        .string()
        .trim()
        .toUpperCase()
        .regex(/^[A-Z0-9_-]{3,32}$/),
      label: text(120),
      amountType: z.enum(["percent", "fixed"]),
      amount: z.number().min(0).max(10_000_000),
      active: z.boolean().default(true),
      maxRedemptions: z
        .number()
        .int()
        .min(1)
        .max(1_000_000)
        .nullable()
        .default(null),
      expiresAt: z.string().datetime().nullable().default(null),
    })
    .strict(),
  z
    .object({
      operation: z.literal("showcase"),
      cohortId: text(64).min(3),
      showcase: showcaseSchema,
    })
    .strict(),
  z
    .object({
      operation: z.literal("receipts"),
      qrEnabled: z.boolean(),
      enabled: z.boolean(),
      note: text(300),
    })
    .strict(),
  z
    .object({
      operation: z.literal("payments"),
      providers: z
        .array(z.enum(["stripe", "paystack"]))
        .min(1)
        .max(2),
    })
    .strict(),
  z
    .object({ operation: z.literal("publish"), published: z.boolean() })
    .strict(),
  z
    .object({
      operation: z.literal("workspace"),
      driveFolderUrl: httpsUrl.refine(
        (u) => new URL(u).hostname === "drive.google.com",
      ),
    })
    .strict(),
]);
export const configureProgrammeSchema = z
  .object({
    courseSlug: slugSchema,
    expectedUpdatedAt: z.string().datetime(),
    changes: z.array(programmeChangeSchema).min(1).max(15),
  })
  .strict();
export const createProgrammeSchema = z
  .object({
    title: text(120).min(2),
    slug: slugSchema,
    tagline: text(240).min(2),
    description: text(600).min(2),
    longDescription: text(100_000).optional(),
    duration: text(120).min(2),
    currency: z.enum(["KES", "NGN", "GHS", "ZAR", "USD"]),
    courseType: z.enum(["live", "self-paced"]).default("live"),
    paymentProviders: z
      .array(z.enum(["stripe", "paystack"]))
      .min(1)
      .max(2)
      .default(["paystack"]),
  })
  .strict();
export const receiptRequestSchema = z
  .object({
    courseSlug: slugSchema,
    paymentId: z.string().regex(/^[a-f0-9]{24}$/i),
    resend: z.boolean().default(false),
  })
  .strict();
export const collaboratorRequestSchema = z
  .object({
    courseSlug: slugSchema,
    email: z.string().trim().email().toLowerCase(),
    name: text(120).optional(),
    role: z.enum(["editor", "co_owner"]).default("editor"),
  })
  .strict();
const pageSettings = z
  .object({
    title: text(120).min(2).optional(),
    description: text(500).optional(),
    publicContext: text(12_000).optional(),
    chatEnabled: z.boolean().optional(),
    imageUrl: httpsUrl.optional(),
    chatName: text(80).optional(),
    chatGreeting: text(400).optional(),
    chatAvatarUrl: httpsUrl.optional(),
  })
  .strict();
export const programmePageSchema = z
  .object({
    courseSlug: slugSchema,
    operation: z.enum(["create", "update", "preview", "publish"]),
    projectId: z.string().uuid().optional(),
    pageId: z.string().uuid().optional(),
    settings: pageSettings.optional(),
    files: z
      .array(
        z
          .object({
            path: z
              .string()
              .min(1)
              .max(200)
              .refine(
                (s) => !s.startsWith("/") && !s.split("/").includes(".."),
              ),
            content: z.string().max(500_000),
          })
          .strict(),
      )
      .max(30)
      .optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.operation !== "create" && (!v.projectId || !v.pageId))
      ctx.addIssue({
        code: "custom",
        message: "Read the page first and supply its projectId and pageId",
      });
  });
export const programmeFilesSchema = z
  .object({
    courseSlug: slugSchema,
    projectId: z.string().uuid(),
    cohortId: text(64).optional(),
    files: z
      .array(
        z
          .object({
            fileId: z.string().uuid(),
            name: text(180).min(1),
            audience: z.enum([
              "organisers",
              "participants",
              "parents",
              "public",
            ]),
            role: z.enum([
              "original",
              "poster",
              "guide",
              "workbook",
              "showcase",
              "asset",
              "other",
            ]),
          })
          .strict(),
      )
      .min(1)
      .max(30),
  })
  .strict();
export type ProgrammeChange = z.infer<typeof programmeChangeSchema>;
export type ConfigureProgramme = z.infer<typeof configureProgrammeSchema>;
export type ProgrammeOperation =
  | { kind: "configure"; input: ConfigureProgramme }
  | { kind: "create"; input: z.infer<typeof createProgrammeSchema> }
  | { kind: "receipt"; input: z.infer<typeof receiptRequestSchema> }
  | { kind: "collaborator"; input: z.infer<typeof collaboratorRequestSchema> }
  | { kind: "files"; input: z.infer<typeof programmeFilesSchema> }
  | { kind: "page"; input: z.infer<typeof programmePageSchema> };

/** Revalidate stored proposals on approval, never trust an action's JSON payload. */
export function parseProgrammeOperation(
  value: ProgrammeOperation,
): ProgrammeOperation {
  switch (value.kind) {
    case "configure":
      return {
        kind: value.kind,
        input: configureProgrammeSchema.parse(value.input),
      };
    case "create":
      return {
        kind: value.kind,
        input: createProgrammeSchema.parse(value.input),
      };
    case "receipt":
      return {
        kind: value.kind,
        input: receiptRequestSchema.parse(value.input),
      };
    case "collaborator":
      return {
        kind: value.kind,
        input: collaboratorRequestSchema.parse(value.input),
      };
    case "files":
      return {
        kind: value.kind,
        input: programmeFilesSchema.parse(value.input),
      };
    case "page":
      return {
        kind: value.kind,
        input: programmePageSchema.parse(value.input),
      };
    default:
      throw new Error("Unknown programme operation");
  }
}
