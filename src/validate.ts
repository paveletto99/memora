import type { Deck, SlideType } from "./types.js";

const supportedSlideTypes = new Set<SlideType>([
  "title",
  "agenda",
  "section",
  "bullets",
  "two_column",
  "comparison",
  "chart",
  "quote",
  "closing",
  "flow",
  "table",
  "architecture",
  "code",
  "sentiment_gauge",
  "journey",
  "demo",
]);

export class DeckValidationError extends Error {
  constructor(public readonly issues: string[]) {
    super(`Invalid deck.json:\n${issues.map((issue) => `- ${issue}`).join("\n")}`);
    this.name = "DeckValidationError";
  }
}

export function validateDeck(value: unknown): Deck {
  const issues: string[] = [];

  if (!isRecord(value)) {
    throw new DeckValidationError(["Root value must be a JSON object."]);
  }

  const meta = value.meta;
  if (!isRecord(meta)) {
    issues.push("meta must be an object.");
  } else if (!isNonEmptyString(meta.title)) {
    issues.push("meta.title must be a non-empty string.");
  }

  const theme = value.theme;
  if (!isRecord(theme)) {
    issues.push("theme must be an object.");
  } else {
    requireString(theme.font, "theme.font", issues);
    requireHexColor(theme.primaryColor, "theme.primaryColor", issues);
    requireHexColor(theme.accentColor, "theme.accentColor", issues);
    requireHexColor(theme.backgroundColor, "theme.backgroundColor", issues);
  }

  if (!Array.isArray(value.slides) || value.slides.length === 0) {
    issues.push("slides must be a non-empty array.");
  } else {
    value.slides.forEach((slide, index) => {
      validateSlide(slide, index, issues);
    });
  }

  if (issues.length > 0) {
    throw new DeckValidationError(issues);
  }

  return value as unknown as Deck;
}

function validateSlide(slide: unknown, index: number, issues: string[]): void {
  const path = `slides[${index}]`;
  if (!isRecord(slide)) {
    issues.push(`${path} must be an object.`);
    return;
  }

  if (!isNonEmptyString(slide.type)) {
    issues.push(`${path}.type must be a non-empty string.`);
    return;
  }

  if (!supportedSlideTypes.has(slide.type as SlideType)) {
    issues.push(`${path}.type '${slide.type}' is not supported.`);
  }

  if (slide.notes !== undefined && typeof slide.notes !== "string") {
    issues.push(`${path}.notes must be a string when provided.`);
  }

  switch (slide.type) {
    case "title":
    case "section":
    case "quote":
    case "closing":
      requireString(slide.title, `${path}.title`, issues);
      break;
    case "bullets":
      requireString(slide.title, `${path}.title`, issues);
      requireStringArray(slide.bullets, `${path}.bullets`, issues);
      break;
    case "two_column":
      requireString(slide.title, `${path}.title`, issues);
      requireTextBlock(slide.left, `${path}.left`, issues);
      requireTextBlock(slide.right, `${path}.right`, issues);
      break;
    case "comparison":
      requireString(slide.title, `${path}.title`, issues);
      if (!Array.isArray(slide.columns) || slide.columns.length === 0) {
        issues.push(`${path}.columns must be a non-empty array.`);
      }
      break;
    case "chart":
      requireString(slide.title, `${path}.title`, issues);
      if (!isRecord(slide.chart)) {
        issues.push(`${path}.chart must be an object.`);
      }
      break;
    default:
      if (slide.title !== undefined && typeof slide.title !== "string") {
        issues.push(`${path}.title must be a string when provided.`);
      }
      break;
  }
}

function requireTextBlock(value: unknown, path: string, issues: string[]): void {
  if (!isRecord(value)) {
    issues.push(`${path} must be an object.`);
    return;
  }

  requireString(value.heading, `${path}.heading`, issues);
  requireStringArray(value.bullets, `${path}.bullets`, issues);
}

function requireString(value: unknown, path: string, issues: string[]): void {
  if (!isNonEmptyString(value)) {
    issues.push(`${path} must be a non-empty string.`);
  }
}

function requireStringArray(value: unknown, path: string, issues: string[]): void {
  if (!Array.isArray(value) || value.length === 0 || !value.every((item) => typeof item === "string")) {
    issues.push(`${path} must be a non-empty array of strings.`);
  }
}

function requireHexColor(value: unknown, path: string, issues: string[]): void {
  if (!isNonEmptyString(value) || !/^#?[0-9a-fA-F]{6}$/.test(value)) {
    issues.push(`${path} must be a 6-digit hex color, with or without '#'.`);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}