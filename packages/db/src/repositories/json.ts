import { Schema } from "effect";
import type { JsonMetadata } from "../types.js";

export function parseJsonArray(value: string | null, fieldName: string): Array<string> {
  if (!value) {
    return [];
  }

  const parsed: unknown = JSON.parse(value);
  if (!isStringArray(parsed)) {
    throw new Error(`${fieldName} must be a JSON array of strings.`);
  }

  return parsed;
}

function isStringArray(value: unknown): value is Array<string> {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

const isJsonObject = Schema.is(Schema.JsonObject);

export function parseJsonRecord(value: string | null, fieldName: string): JsonMetadata | undefined {
  if (!value) {
    return undefined;
  }

  const parsed: unknown = JSON.parse(value);
  if (!isJsonObject(parsed)) {
    throw new Error(`${fieldName} must be a JSON object.`);
  }

  return parsed;
}

export function stringifyJsonArray(values: ReadonlyArray<string>, fieldName: string): string {
  values.forEach((value) => {
    assertNonEmptyString(value, fieldName);
  });
  return JSON.stringify([...values]);
}

export function stringifyJsonRecord(value: JsonMetadata | undefined): string | null {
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
