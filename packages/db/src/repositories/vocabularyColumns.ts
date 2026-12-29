import {
  AuditAction,
  AuditTargetType,
  JobRunStatus,
  JobRunType,
  MemoryArtifactSourceType,
  MemoryConfidence,
  MemoryConflictSeverity,
  MemoryConflictStatus,
  MemoryConflictType,
  MemoryStatus,
  MemoryType,
  MemoryVisibility,
  SkillStatus,
} from "@memora/core/domain";
import { Schema } from "effect";

// The migrations keep vocabulary values in unconstrained TEXT columns, so a row written outside the
// repositories can hold any string. Reading one throws rather than returning a record whose type
// claims the value is impossible.
function vocabularyColumnReader<Vocabulary extends Schema.Constraint>(
  vocabulary: Vocabulary,
): (value: string, column: string, rowId: string) => Vocabulary["Type"] {
  const isVocabularyValue = Schema.is(vocabulary);

  return (value, column, rowId) => {
    if (!isVocabularyValue(value)) {
      throw new Error(`Unknown persisted value ${JSON.stringify(value)} in ${column} for id ${rowId}.`);
    }

    return value;
  };
}

export const readAuditAction = vocabularyColumnReader(AuditAction);
export const readAuditTargetType = vocabularyColumnReader(AuditTargetType);
export const readJobRunStatus = vocabularyColumnReader(JobRunStatus);
export const readJobRunType = vocabularyColumnReader(JobRunType);
export const readMemoryArtifactSourceType = vocabularyColumnReader(MemoryArtifactSourceType);
export const readMemoryConfidence = vocabularyColumnReader(MemoryConfidence);
export const readMemoryConflictSeverity = vocabularyColumnReader(MemoryConflictSeverity);
export const readMemoryConflictStatus = vocabularyColumnReader(MemoryConflictStatus);
export const readMemoryConflictType = vocabularyColumnReader(MemoryConflictType);
export const readMemoryStatus = vocabularyColumnReader(MemoryStatus);
export const readMemoryType = vocabularyColumnReader(MemoryType);
export const readMemoryVisibility = vocabularyColumnReader(MemoryVisibility);
export const readSkillStatus = vocabularyColumnReader(SkillStatus);
