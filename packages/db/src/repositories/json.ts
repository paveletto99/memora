export function parseJsonArray(value: string | null, fieldName: string): Array<string> {
  if (!value) {
    return [];
  }

  const parsed = JSON.parse(value) as unknown;
  if (!isStringArray(parsed)) {
    throw new Error(`${fieldName} must be a JSON array of strings.`);
  }

  return parsed;
}

function isStringArray(value: unknown): value is Array<string> {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

export function parseJsonRecord(value: string | null, fieldName: string): Record<string, unknown> | undefined {
  if (!value) {
    return undefined;
  }

  const parsed = JSON.parse(value) as unknown;
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error(`${fieldName} must be a JSON object.`);
  }

  return parsed as Record<string, unknown>;
}

export function stringifyJsonArray(values: ReadonlyArray<string>, fieldName: string): string {
  values.forEach((value) => {
    assertNonEmptyString(value, fieldName);
  });
  return JSON.stringify([...values]);
}

export function stringifyJsonRecord(value: Record<string, unknown> | undefined): string | null {
  return value ? JSON.stringify(value) : null;
}

export function assertNonEmptyString(value: string, fieldName: string): void {
  if (value.trim().length === 0) {
    throw new Error(`${fieldName} must be a non-empty string.`);
  }
}

export function normalizeLimit(limit: number | undefined, fallback: number): number {
  if (limit === undefined) {
    return fallback;
  }

  if (!Number.isInteger(limit) || limit <= 0) {
    throw new Error("limit must be a positive integer.");
  }

  return limit;
}
