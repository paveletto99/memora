import type { BadgeTone, MemoryConfidence, MemoryStatus, MemoryType, RiskLevel } from "$lib/mvp-data";

const dateFormatter = new Intl.DateTimeFormat("en", {
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  month: "short",
});

export function formatDate(value: string): string {
  return dateFormatter.format(new Date(value));
}

export function memoryTypeLabel(type: MemoryType): string {
  return type.replaceAll("_", " ");
}

export function statusTone(status: MemoryStatus): BadgeTone {
  if (status === "approved") {
    return "success";
  }

  if (status === "rejected" || status === "deprecated") {
    return "danger";
  }

  return "warning";
}

export function riskTone(level: RiskLevel): BadgeTone {
  if (level === "high") {
    return "danger";
  }

  if (level === "medium") {
    return "warning";
  }

  return "neutral";
}

export function confidenceTone(confidence: MemoryConfidence): BadgeTone {
  if (confidence === "high") {
    return "success";
  }

  if (confidence === "medium") {
    return "accent";
  }

  return "warning";
}
