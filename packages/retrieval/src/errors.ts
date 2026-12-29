import { Schema } from "effect";

/**
 * RetrievalError labels. The pipeline stages come first, in pipeline order, and name their spans
 * (`Retrieval.<stage>`); `embedding` labels EmbeddingProvider failures.
 */
export const RETRIEVAL_STAGES = [
  "query_analysis",
  "weighting",
  "lexical",
  "dense",
  "fusion",
  "hydration",
  "filtering",
  "reranking",
  "dedupe",
  "conflicts",
  "context_building",
  "trace_recording",
  "embedding",
] as const;
export const RetrievalStage = Schema.Literals(RETRIEVAL_STAGES);
export type RetrievalStage = typeof RetrievalStage.Type;

/**
 * A retrieval port (query analyzer, retriever, fusion engine, hydrator, filter, reranker, deduper,
 * conflict detector, context builder, trace recorder, embedding provider) threw or rejected, or
 * returned data that breaks its contract. `cause` holds the original error; the message names only
 * the stage, so it carries no SQL or file paths.
 */
export class RetrievalError extends Schema.TaggedError<RetrievalError>()("RetrievalError", {
  cause: Schema.Defect(),
  stage: RetrievalStage,
}) {
  override get message(): string {
    return `Retrieval stage ${this.stage} failed.`;
  }
}
