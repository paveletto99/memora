import PptxGenModule from "pptxgenjs";

export type PptxOptions = Record<string, unknown>;

export interface PptxTextRun {
  text: string;
  options?: PptxOptions;
}

export interface PptxTableCell {
  text: string;
  options?: PptxOptions;
}

export interface PptxSlide {
  background?: { color: string };
  addShape(shapeName: string, options?: PptxOptions): PptxSlide;
  addText(text: string | PptxTextRun[], options?: PptxOptions): PptxSlide;
  addChart(type: string, data: unknown[], options?: PptxOptions): PptxSlide;
  addTable(rows: PptxTableCell[][], options?: PptxOptions): PptxSlide;
  addNotes(notes: string): PptxSlide;
}

export interface PptxPresentation {
  layout: string;
  author: string;
  company: string;
  subject: string;
  title: string;
  theme: {
    headFontFace?: string;
    bodyFontFace?: string;
  };
  ShapeType: Record<string, string>;
  ChartType: Record<string, string>;
  addSlide(): PptxSlide;
  writeFile(options: { fileName: string }): Promise<string>;
}

type PptxConstructor = new () => PptxPresentation;

export function createPresentation(): PptxPresentation {
  const Constructor = PptxGenModule as unknown as PptxConstructor;
  return new Constructor();
}