export type MemoraErrorCode =
  | "ValidationError"
  | "UnauthorizedError"
  | "NotFoundError"
  | "InvalidStateError"
  | "ConflictError"
  | "InternalError";

export class MemoraDomainError extends Error {
  readonly code: MemoraErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(code: MemoraErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "MemoraDomainError";
    this.code = code;
    this.details = details;
  }
}

export function isMemoraDomainError(error: unknown): error is MemoraDomainError {
  return error instanceof MemoraDomainError;
}
