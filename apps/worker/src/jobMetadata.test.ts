import { describe, expect, it } from "@effect/vitest";
import type { PersistedJobRun } from "@memora/db";
import { Effect } from "effect";
import type { Schema } from "effect";
import {
  ArtifactIngestionMetadata,
  ConflictDetectionMetadata,
  decodeJobMetadata,
  ExtractionEnqueueMetadata,
  requireMetadataPayload,
  RetrievalEvaluationMetadata,
  SkillDraftMetadata,
  SkillDraftSourceMetadata,
} from "./jobMetadata.js";

// Failed jobs record these messages as `errorMessage`; they match what the worker reported before
// it decoded metadata with Schema.
const failures: Array<[name: string, schema: Schema.ConstraintDecoder<unknown>, metadata: unknown, message: string]> = [
  ["missing sourceType", ArtifactIngestionMetadata, {}, "metadata.sourceType must be a non-empty string."],
  [
    "null sourceType",
    ArtifactIngestionMetadata,
    { sourceType: null, title: "x" },
    "metadata.sourceType must be a non-empty string.",
  ],
  ["non-string sourceType", ArtifactIngestionMetadata, { sourceType: 5 }, "metadata.sourceType must be a string."],
  [
    "blank sourceType",
    ArtifactIngestionMetadata,
    { sourceType: " ", title: "x" },
    "metadata.sourceType must be a non-empty string.",
  ],
  [
    "unsupported sourceType",
    ArtifactIngestionMetadata,
    { sourceType: "bogus", title: 5 },
    "sourceType bogus is not supported.",
  ],
  [
    "unsupported sourceType that looks like an index placeholder",
    ArtifactIngestionMetadata,
    { sourceType: "{index}" },
    "sourceType {index} is not supported.",
  ],
  [
    "missing title",
    ArtifactIngestionMetadata,
    { sourceType: " markdown " },
    "metadata.title must be a non-empty string.",
  ],
  [
    "empty title before an unsupported visibility",
    ArtifactIngestionMetadata,
    { sourceType: "markdown", suggestedVisibility: "public", title: "" },
    "metadata.title must be a non-empty string.",
  ],
  [
    "unsupported visibility",
    ArtifactIngestionMetadata,
    { sourceType: "markdown", suggestedVisibility: "public", title: "x" },
    "visibility public is not supported.",
  ],
  [
    "non-string visibility",
    ArtifactIngestionMetadata,
    { sourceType: "markdown", suggestedVisibility: 7, title: "x" },
    "metadata.suggestedVisibility must be a string.",
  ],
  [
    "empty visibility",
    ArtifactIngestionMetadata,
    { sourceType: "markdown", suggestedVisibility: "", title: "x" },
    "metadata.suggestedVisibility must be a non-empty string.",
  ],
  [
    "non-string rawText before rawTextPath",
    ArtifactIngestionMetadata,
    { rawText: 5, rawTextPath: 6, sourceType: "markdown", title: "x" },
    "metadata.rawText must be a string.",
  ],
  [
    "blank rawText",
    ArtifactIngestionMetadata,
    { rawText: "  ", sourceType: "markdown", title: "x" },
    "metadata.rawText must be a non-empty string.",
  ],
  [
    "non-string rawTextPath",
    ArtifactIngestionMetadata,
    { rawTextPath: 6, sourceType: "markdown", title: "x" },
    "metadata.rawTextPath must be a string.",
  ],
  [
    "non-string contentHash",
    ArtifactIngestionMetadata,
    { contentHash: false, sourceType: "markdown", title: "x" },
    "metadata.contentHash must be a string.",
  ],
  [
    "blank id",
    ArtifactIngestionMetadata,
    { id: "  ", sourceType: "markdown", title: "x" },
    "metadata.id must be a non-empty string.",
  ],
  [
    "missing results",
    RetrievalEvaluationMetadata,
    { relevantIds: ["a"] },
    "retrieval evaluation metadata.results must be an array.",
  ],
  [
    "null results",
    RetrievalEvaluationMetadata,
    { results: null },
    "retrieval evaluation metadata.results must be an array.",
  ],
  [
    "string results",
    RetrievalEvaluationMetadata,
    { results: "x" },
    "retrieval evaluation metadata.results must be an array.",
  ],
  [
    "non-object result",
    RetrievalEvaluationMetadata,
    { relevantIds: ["a"], results: [5] },
    "retrieval evaluation result 0 must be an object.",
  ],
  [
    "array result",
    RetrievalEvaluationMetadata,
    { relevantIds: ["a"], results: [{ id: "a" }, []] },
    "retrieval evaluation result 1 must be an object.",
  ],
  [
    "non-string result id before a later bad result",
    RetrievalEvaluationMetadata,
    { results: [{ id: 5 }, 7] },
    "metadata.id must be a string.",
  ],
  ["missing result id", RetrievalEvaluationMetadata, { results: [{}] }, "metadata.id must be a non-empty string."],
  [
    "non-number relevance",
    RetrievalEvaluationMetadata,
    { results: [{ id: "a", relevance: "x" }] },
    "metadata.relevance must be a number.",
  ],
  [
    "NaN relevance",
    RetrievalEvaluationMetadata,
    { results: [{ id: "a", relevance: Number.NaN }] },
    "metadata.relevance must be a number.",
  ],
  ["zero k", RetrievalEvaluationMetadata, { k: 0, results: [] }, "metadata.k must be a positive integer."],
  ["fractional k", RetrievalEvaluationMetadata, { k: 1.5, results: [] }, "metadata.k must be a positive integer."],
  ["string k", RetrievalEvaluationMetadata, { k: "2", results: [] }, "metadata.k must be a number."],
  [
    "missing relevantIds",
    RetrievalEvaluationMetadata,
    { results: [] },
    "metadata.relevantIds must contain at least one string.",
  ],
  [
    "empty relevantIds",
    RetrievalEvaluationMetadata,
    { relevantIds: [], results: [] },
    "metadata.relevantIds must contain at least one string.",
  ],
  [
    "null relevantIds",
    RetrievalEvaluationMetadata,
    { relevantIds: null, results: [] },
    "metadata.relevantIds must contain at least one string.",
  ],
  [
    "string relevantIds",
    RetrievalEvaluationMetadata,
    { relevantIds: "a", results: [] },
    "metadata.relevantIds must be an array of strings.",
  ],
  [
    "non-string relevantId",
    RetrievalEvaluationMetadata,
    { relevantIds: ["a", 2], results: [] },
    "metadata.relevantIds[1] must be a string.",
  ],
  [
    "blank relevantId",
    RetrievalEvaluationMetadata,
    { relevantIds: ["a", " "], results: [] },
    "metadata.relevantIds[1] must be a non-empty string.",
  ],
  [
    "missing sourceMemoryIds",
    SkillDraftSourceMetadata,
    {},
    "metadata.sourceMemoryIds must contain at least one string.",
  ],
  ["non-string description", SkillDraftMetadata, { description: 5 }, "metadata.description must be a string."],
  ["empty name", SkillDraftMetadata, { name: "" }, "metadata.name must be a non-empty string."],
  [
    "string requiredTools",
    SkillDraftMetadata,
    { requiredTools: "x" },
    "metadata.requiredTools must be an array of strings.",
  ],
  ["null requiredTool", SkillDraftMetadata, { requiredTools: [null] }, "metadata.requiredTools[0] must be a string."],
  [
    "non-boolean enqueueExtraction",
    ExtractionEnqueueMetadata,
    { enqueueExtraction: "yes" },
    "metadata.enqueueExtraction must be a boolean.",
  ],
  [
    "non-string staleUpdatedBefore",
    ConflictDetectionMetadata,
    { staleUpdatedBefore: 5 },
    "metadata.staleUpdatedBefore must be a string.",
  ],
];

describe("decodeJobMetadata", () => {
  it.effect.each(failures)("reports %s", ([, schema, metadata, message]) =>
    Effect.gen(function* () {
      const error = yield* decodeJobMetadata(schema, metadata).pipe(Effect.flip);

      expect(error).toMatchObject({ _tag: "ValidationError", message });
    }),
  );

  it.effect("trims strings, drops null and unknown fields, and keeps present values", () =>
    Effect.gen(function* () {
      expect(
        yield* decodeJobMetadata(ArtifactIngestionMetadata, {
          contentHash: "sha256:abc",
          enqueueExtraction: false,
          id: " artifact-1 ",
          rawText: " Decision text ",
          rawTextPath: "artifacts/a.md",
          sourceType: " llm_thread ",
          suggestedVisibility: " org ",
          title: " Title ",
        }),
      ).toStrictEqual({
        contentHash: "sha256:abc",
        id: "artifact-1",
        rawText: "Decision text",
        rawTextPath: "artifacts/a.md",
        sourceType: "llm_thread",
        suggestedVisibility: "org",
        title: "Title",
      });
      expect(
        yield* decodeJobMetadata(ArtifactIngestionMetadata, {
          rawText: null,
          sourceType: "markdown",
          suggestedVisibility: null,
          title: "x",
        }),
      ).toStrictEqual({ sourceType: "markdown", title: "x" });
      expect(
        yield* decodeJobMetadata(RetrievalEvaluationMetadata, {
          k: 2,
          relevantIds: [" a "],
          results: [
            { id: " a ", relevance: 2 },
            { id: "b", relevance: null },
          ],
        }),
      ).toStrictEqual({ k: 2, relevantIds: ["a"], results: [{ id: "a", relevance: 2 }, { id: "b" }] });
      expect(yield* decodeJobMetadata(SkillDraftMetadata, { requiredTools: [] })).toStrictEqual({ requiredTools: [] });
      expect(yield* decodeJobMetadata(SkillDraftSourceMetadata, { sourceMemoryIds: [" m1 ", "m2"] })).toStrictEqual({
        sourceMemoryIds: ["m1", "m2"],
      });
      expect(yield* decodeJobMetadata(ExtractionEnqueueMetadata, { enqueueExtraction: null })).toStrictEqual({});
    }),
  );
});

describe("requireMetadataPayload", () => {
  it.effect("fails when the job has no metadata", () =>
    Effect.gen(function* () {
      const job: PersistedJobRun = {
        attempts: 0,
        id: "job-1",
        maxAttempts: 3,
        queuedAt: "2026-05-28T10:00:00.000Z",
        status: "queued",
        teamId: "team-1",
        type: "artifact_ingestion",
      };

      expect(yield* requireMetadataPayload(job, "artifact ingestion").pipe(Effect.flip)).toMatchObject({
        _tag: "ValidationError",
        message: "artifact ingestion job requires metadata payload.",
      });
      expect(yield* requireMetadataPayload({ ...job, metadata: { a: 1 } }, "artifact ingestion")).toStrictEqual({
        a: 1,
      });
    }),
  );
});
