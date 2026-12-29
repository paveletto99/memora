import { MemoryArtifactSourceType, MemoryVisibility, ValidationError } from "@memora/core/domain";
import type { PersistedJobRun } from "@memora/db";
import { Effect, Option, Predicate, Schema, SchemaIssue, SchemaTransformation } from "effect";

// Job metadata is JSON written by whoever queued the job. These schemas decode it with the messages
// that failed jobs have always recorded: a field is named `metadata.<field>` wherever it sits, `null`
// counts as absent, and strings are trimmed and must not be blank.

// Stands for the index of the array element a message is about; decodeJobMetadata fills it in from
// the issue's path. Only element messages use it, and they never contain decoded values.
const INDEX = "{index}";

/** A string, trimmed, that must not be blank. */
function nonEmptyString(label: string) {
  return Schema.String.annotate({ message: `${label} must be a string.` }).pipe(
    Schema.decodeTo(
      Schema.String.check(Schema.isNonEmpty({ message: `${label} must be a non-empty string.` })),
      SchemaTransformation.trim(),
    ),
  );
}

function nullishOr<S extends Schema.Top>(schema: S, message: string) {
  return Schema.NullishOr(schema).annotate({ message });
}

function withoutNullish<T>() {
  return SchemaTransformation.transformOptional<T, T | null | undefined>({
    decode: (value) => Option.flatMap(value, Option.fromNullishOr),
    encode: (value) => value,
  });
}

/** An optional field whose `null` or `undefined` value decodes to a missing key. */
function optionalField<T, E>(schema: Schema.Codec<T | null | undefined, E>, type: Schema.Codec<T>) {
  return Schema.optionalKey(schema).pipe(Schema.decodeTo(Schema.optionalKey(type), withoutNullish<T>()));
}

/** A field that must be present and not `null`; `message` reports both. */
function requiredField<T, E>(schema: Schema.Codec<T | null | undefined, E>, message: string) {
  return schema.pipe(
    Schema.refine(Predicate.isNotNullish, { message }),
    Schema.annotateKey({ messageMissingKey: message }),
  );
}

function nullishString(field: string) {
  return nullishOr(nonEmptyString(`metadata.${field}`), `metadata.${field} must be a string.`);
}

function optionalString(field: string) {
  return optionalField(nullishString(field), Schema.String);
}

function requiredString(field: string) {
  return requiredField(nullishString(field), `metadata.${field} must be a non-empty string.`);
}

function optionalBoolean(field: string) {
  return optionalField(nullishOr(Schema.Boolean, `metadata.${field} must be a boolean.`), Schema.Boolean);
}

function number(field: string) {
  return Schema.Number.check(
    Schema.makeFilter((value: number) => !Number.isNaN(value), { message: `metadata.${field} must be a number.` }),
  );
}

function optionalNumber(field: string) {
  return optionalField(nullishOr(number(field), `metadata.${field} must be a number.`), Schema.Number);
}

function optionalPositiveInteger(field: string) {
  const positiveInteger = number(field).check(
    Schema.makeFilter((value: number) => Number.isInteger(value) && value > 0, {
      message: `metadata.${field} must be a positive integer.`,
    }),
  );

  return optionalField(nullishOr(positiveInteger, `metadata.${field} must be a number.`), Schema.Number);
}

function nullishStringArray(field: string) {
  return nullishOr(
    Schema.mutable(Schema.Array(nonEmptyString(`metadata.${field}[${INDEX}]`))),
    `metadata.${field} must be an array of strings.`,
  );
}

function optionalStringArray(field: string) {
  return optionalField(nullishStringArray(field), Schema.mutable(Schema.Array(Schema.String)));
}

function requiredStringArray(field: string) {
  const message = `metadata.${field} must contain at least one string.`;

  return requiredField(nullishStringArray(field), message).check(Schema.isNonEmpty({ message }));
}

/** Narrows a decoded string to `vocabulary`, reporting any other value as `<label> <value> is not supported.` */
function supported<Literal extends string>(vocabulary: Schema.Codec<Literal>, label: string) {
  const isSupported = Schema.is(vocabulary);

  return <S extends Schema.Codec<string, unknown>>(schema: S) =>
    schema.pipe(
      Schema.check(Schema.makeFilter((value: string) => isSupported(value) || `${label} ${value} is not supported.`)),
      Schema.decodeTo(vocabulary),
    );
}

/** The artifact an `artifact_ingestion` job ingests. */
export const ArtifactIngestionMetadata = Schema.Struct({
  sourceType: requiredField(
    nullishOr(
      nonEmptyString("metadata.sourceType").pipe(supported(MemoryArtifactSourceType, "sourceType")),
      "metadata.sourceType must be a string.",
    ),
    "metadata.sourceType must be a non-empty string.",
  ),
  title: requiredString("title"),
  suggestedVisibility: optionalField(
    nullishOr(
      nonEmptyString("metadata.suggestedVisibility").pipe(supported(MemoryVisibility, "visibility")),
      "metadata.suggestedVisibility must be a string.",
    ),
    MemoryVisibility,
  ),
  rawText: optionalString("rawText"),
  rawTextPath: optionalString("rawTextPath"),
  contentHash: optionalString("contentHash"),
  id: optionalString("id"),
});
export type ArtifactIngestionMetadata = typeof ArtifactIngestionMetadata.Type;

export const ExtractionEnqueueMetadata = Schema.Struct({
  enqueueExtraction: optionalBoolean("enqueueExtraction"),
});

export const ConflictDetectionMetadata = Schema.Struct({
  staleUpdatedBefore: optionalString("staleUpdatedBefore"),
});

export const RetrievalEvaluationMetadata = Schema.Struct({
  results: Schema.mutable(
    Schema.Array(
      Schema.Struct({
        id: requiredString("id"),
        relevance: optionalNumber("relevance"),
      }).annotate({ message: `retrieval evaluation result ${INDEX} must be an object.` }),
    ),
  )
    .annotate({ message: "retrieval evaluation metadata.results must be an array." })
    .pipe(Schema.annotateKey({ messageMissingKey: "retrieval evaluation metadata.results must be an array." })),
  k: optionalPositiveInteger("k"),
  relevantIds: requiredStringArray("relevantIds"),
});
export type RetrievalEvaluationMetadata = typeof RetrievalEvaluationMetadata.Type;

export const SkillDraftSourceMetadata = Schema.Struct({
  sourceMemoryIds: requiredStringArray("sourceMemoryIds"),
});

export const SkillDraftMetadata = Schema.Struct({
  description: optionalString("description"),
  name: optionalString("name"),
  promptTemplate: optionalString("promptTemplate"),
  requiredTools: optionalStringArray("requiredTools"),
  version: optionalString("version"),
});
export type SkillDraftMetadata = typeof SkillDraftMetadata.Type;

const formatIssues = SchemaIssue.makeFormatterStandardSchemaV1();

/** Decodes `metadata` with `schema`, failing with a ValidationError that carries the first problem. */
export function decodeJobMetadata<S extends Schema.ConstraintDecoder<unknown>>(
  schema: S,
  metadata: unknown,
): Effect.Effect<S["Type"], ValidationError> {
  return Schema.decodeUnknownEffect(schema)(metadata).pipe(
    Effect.mapError((error) => {
      const [issue] = formatIssues(error.issue).issues;
      if (issue === undefined) {
        return new ValidationError({ message: error.message });
      }

      const index = issue.path?.findLast(Predicate.isNumber);
      return new ValidationError({
        message: index === undefined ? issue.message : issue.message.replaceAll(INDEX, String(index)),
      });
    }),
  );
}

/** The job's metadata object, which jobs that carry their whole payload there must have. */
export function requireMetadataPayload(
  job: PersistedJobRun,
  jobDescription: string,
): Effect.Effect<NonNullable<PersistedJobRun["metadata"]>, ValidationError> {
  return Predicate.isObject(job.metadata)
    ? Effect.succeed(job.metadata)
    : Effect.fail(new ValidationError({ message: `${jobDescription} job requires metadata payload.` }));
}
