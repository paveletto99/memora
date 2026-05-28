import type { ContextPacket, RetrievalDiagnostics, RetrievalDiagnosticsInput } from "./types.js";

const EMPTY_OMITTED: ContextPacket["omitted"] = {
  duplicate: 0,
  lowScore: 0,
  stale: 0,
  unauthorized: 0,
};

export function createRetrievalDiagnostics(input: RetrievalDiagnosticsInput): RetrievalDiagnostics {
  return {
    denseResultIds: input.denseResults.map((result) => result.chunkId),
    fusedResultIds: input.fusedResults.map((result) => result.id),
    lexicalResultIds: input.lexicalResults.map((result) => result.chunkId),
    omitted: {
      ...EMPTY_OMITTED,
      ...input.omitted,
    },
  };
}
