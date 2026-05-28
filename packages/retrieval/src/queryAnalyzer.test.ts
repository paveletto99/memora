import { describe, expect, it } from "vitest";

import { analyzeQuery, createQueryAnalyzer } from "./queryAnalyzer.js";

describe("createQueryAnalyzer", () => {
  it("extracts exact debugging signals for identifier-heavy failure questions", () => {
    const analyzer = createQueryAnalyzer();

    const features = analyzer.analyzeQuery("Why did retrieve_memory fail for project_id AUTH-241?");

    expect(features).toMatchObject({
      codeSymbols: ["retrieve_memory", "project_id"],
      desiredMemoryTypes: ["failure_lesson", "procedure", "decision"],
      intent: "debugging",
      issueIds: ["AUTH-241"],
      projectHints: ["AUTH"],
      quotedTerms: [],
    });
    expect(features.entities).toEqual(expect.arrayContaining(["AUTH-241", "retrieve_memory", "project_id"]));
    expect(features.exactTerms).toEqual(expect.arrayContaining(["AUTH-241", "retrieve_memory", "project_id"]));
    expect(features.exactnessScore).toBeGreaterThanOrEqual(0.75);
    expect(features.semanticScore).toBeGreaterThanOrEqual(0.3);
  });

  it("classifies broad memory questions as conceptual lookup", () => {
    const features = analyzeQuery("How should agents safely use shared memory?");

    expect(features.intent).toBe("conceptual_lookup");
    expect(features.semanticScore).toBeGreaterThan(features.exactnessScore);
    expect(features.semanticScore).toBeGreaterThanOrEqual(0.75);
    expect(features.exactTerms).toEqual([]);
  });

  it("recognizes decision recall and preserves acronyms as exact entities", () => {
    const features = analyzeQuery("Why did we choose MCP over GraphQL for the agent interface?");

    expect(features.intent).toBe("decision_recall");
    expect(features.desiredMemoryTypes).toEqual(["decision"]);
    expect(features.entities).toEqual(expect.arrayContaining(["MCP", "GraphQL"]));
    expect(features.exactTerms).toEqual(expect.arrayContaining(["MCP", "GraphQL"]));
  });

  it("recognizes file paths and type symbols as exact lookup signals", () => {
    const features = analyzeQuery("src/retrieval/fusion.ts ContextPacket");

    expect(features.intent).toBe("exact_lookup");
    expect(features.codeSymbols).toContain("ContextPacket");
    expect(features.exactTerms).toEqual(expect.arrayContaining(["src/retrieval/fusion.ts", "ContextPacket"]));
    expect(features.exactnessScore).toBeGreaterThan(features.semanticScore);
  });

  it("recognizes skill generation requests and related memory type hints", () => {
    const features = analyzeQuery("Generate an onboarding skill from auth decisions");

    expect(features.intent).toBe("skill_generation");
    expect(features.desiredMemoryTypes).toEqual(["decision", "skill_candidate", "prompt_pattern", "procedure"]);
  });
});
