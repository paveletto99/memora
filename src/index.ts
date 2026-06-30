import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createPresentation } from "./pptx.js";
import { renderDeck } from "./templates.js";
import { DeckValidationError, validateDeck } from "./validate.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "..");
const inputPath = path.join(projectRoot, "docs/slides/team_context_engine_deck.json");
const outputPath = path.join(projectRoot, "docs/slides/output/deck.pptx");

async function main(): Promise<void> {
  const rawDeck = await readDeckJson(inputPath);
  const deck = validateDeck(rawDeck);

  const pptx = createPresentation();
  pptx.layout = "LAYOUT_WIDE";
  pptx.author = deck.meta.author ?? "MEMORA";
  pptx.company = "MEMORA";
  pptx.subject = deck.meta.subtitle ?? "Team Context Engine slide deck";
  pptx.title = deck.meta.title;
  pptx.theme = {
    headFontFace: deck.theme.font,
    bodyFontFace: deck.theme.font,
  };

  renderDeck(pptx, deck);

  await mkdir(path.dirname(outputPath), { recursive: true });
  await pptx.writeFile({ fileName: outputPath });
  console.log(`Generated ${path.relative(projectRoot, outputPath)} from ${path.relative(projectRoot, inputPath)}`);
}

async function readDeckJson(filePath: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(filePath, "utf8")) as unknown;
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new Error(`Unable to parse ${path.relative(projectRoot, filePath)} as JSON: ${error.message}`);
    }
    throw error;
  }
}

main().catch((error: unknown) => {
  if (error instanceof DeckValidationError) {
    console.error(error.message);
  } else if (error instanceof Error) {
    console.error(error.message);
  } else {
    console.error(error);
  }
  process.exitCode = 1;
});