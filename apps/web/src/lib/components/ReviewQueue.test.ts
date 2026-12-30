import { mvpData } from "$lib/mvp-data";
import type { ReviewCandidate } from "$lib/mvp-data";
import { render } from "svelte/server";
import { describe, expect, it } from "vitest";
import ReviewQueue from "./ReviewQueue.svelte";

const [firstCandidate] = mvpData.candidates;
if (!firstCandidate) {
  throw new Error("mvpData has no review candidates");
}

const candidate: ReviewCandidate = {
  ...firstCandidate,
  confidence: "low",
  id: "cand-under-review",
  sourceArtifactId: "art-under-review",
  sourceSpan: "turns 4-9",
  visibility: "private",
};

function renderQueue(selectedCandidate: ReviewCandidate): string {
  return render(ReviewQueue, {
    props: {
      candidates: [firstCandidate, selectedCandidate],
      conflicts: [],
      onOpenArtifact: () => {},
      onOpenConflict: () => {},
      onOpenEditor: () => {},
      onSelectCandidate: () => {},
      selectedCandidate,
    },
  }).body;
}

/** The text a reviewer sees in the selected-candidate panel, one entry per text node, in order. */
function panelText(html: string): Array<string> {
  return html
    .slice(html.indexOf("<aside"), html.indexOf("</aside>"))
    .replaceAll(/<!--[\s\S]*?-->/g, "")
    .split(/<[^>]+>/)
    .map((text) => text.trim())
    .filter((text) => text !== "");
}

describe("ReviewQueue", () => {
  it("shows the selected candidate's status, confidence, visibility, and provenance", () => {
    const text = panelText(renderQueue(candidate));

    expect(text).toEqual(expect.arrayContaining(["draft", "low", "private"]));
    expect(text[text.indexOf("artifact") + 1]).toBe("art-under-review");
    expect(text[text.indexOf("span") + 1]).toBe("turns 4-9");
  });

  it.each(["approveMemory", "rejectMemory"])("posts %s for the selected candidate", (action) => {
    const forms = renderQueue(candidate).match(new RegExp(`<form[^>]*action="\\?/${action}"[\\s\\S]*?</form>`, "g"));

    expect(forms).not.toBeNull();
    for (const form of forms ?? []) {
      expect(form).toContain('name="candidateId" value="cand-under-review"');
    }
  });
});
