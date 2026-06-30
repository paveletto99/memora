import type { PptxPresentation, PptxSlide, PptxTableCell } from "./pptx.js";
import type { Deck, DeckSlide, DeckTheme, FlowStep, Reference } from "./types.js";

const SLIDE_W = 13.333;
const SLIDE_H = 7.5;
const MARGIN_X = 0.62;
const TEXT_COLOR = "111827";
const WHITE = "FFFFFF";

type Slide = PptxSlide;
type Presentation = PptxPresentation;

interface RenderContext {
  pptx: Presentation;
  deck: Deck;
  theme: Required<Pick<DeckTheme, "font" | "primaryColor" | "accentColor" | "backgroundColor">> & DeckTheme;
  slideNumber: number;
  totalSlides: number;
}

export function renderDeck(pptx: Presentation, deck: Deck): void {
  const theme = normalizeTheme(deck.theme);

  deck.slides.forEach((deckSlide, index) => {
    const slide = pptx.addSlide();
    slide.background = { color: theme.backgroundColor };

    const context: RenderContext = {
      pptx,
      deck,
      theme,
      slideNumber: index + 1,
      totalSlides: deck.slides.length,
    };

    renderSlide(slide, deckSlide, context);
    addSpeakerNotes(slide, deckSlide, deck.references ?? []);

    if (index > 0) {
      addSlideNumber(slide, context);
    }
  });
}

function renderSlide(slide: Slide, deckSlide: DeckSlide, context: RenderContext): void {
  switch (deckSlide.type) {
    case "title":
      renderTitleSlide(slide, deckSlide, context);
      break;
    case "section":
      renderSectionSlide(slide, deckSlide, context);
      break;
    case "bullets":
      renderBulletsSlide(slide, deckSlide, context);
      break;
    case "two_column":
      renderTwoColumnSlide(slide, deckSlide, context);
      break;
    case "comparison":
      renderComparisonSlide(slide, deckSlide, context);
      break;
    case "chart":
      renderChartSlide(slide, deckSlide, context);
      break;
    case "quote":
      renderQuoteSlide(slide, deckSlide, context);
      break;
    case "closing":
      renderClosingSlide(slide, deckSlide, context);
      break;
    case "agenda":
      renderAgendaSlide(slide, deckSlide, context);
      break;
    case "flow":
      renderFlowSlide(slide, deckSlide, context);
      break;
    case "table":
      renderTableSlide(slide, deckSlide, context);
      break;
    case "architecture":
      renderArchitectureSlide(slide, deckSlide, context);
      break;
    case "code":
      renderCodeSlide(slide, deckSlide, context);
      break;
    case "sentiment_gauge":
      renderGaugeSlide(slide, deckSlide, context);
      break;
    case "journey":
      renderJourneySlide(slide, deckSlide, context);
      break;
    case "demo":
      renderDemoSlide(slide, deckSlide, context);
      break;
  }
}

function renderTitleSlide(slide: Slide, deckSlide: DeckSlide, context: RenderContext): void {
  const { theme, pptx } = context;
  slide.addShape(pptx.ShapeType.rect, {
    x: 0,
    y: 0,
    w: SLIDE_W,
    h: SLIDE_H,
    fill: { color: theme.primaryColor },
    line: { color: theme.primaryColor },
  });
  slide.addShape(pptx.ShapeType.rect, {
    x: 0,
    y: 0,
    w: SLIDE_W,
    h: SLIDE_H,
    fill: { color: theme.accentColor, transparency: 82 },
    line: { color: theme.accentColor, transparency: 100 },
  });
  slide.addShape(pptx.ShapeType.line, {
    x: MARGIN_X,
    y: 1.18,
    w: 2.05,
    h: 0,
    line: { color: theme.accentColor, width: 4 },
  });
  slide.addText(deckSlide.title ?? context.deck.meta.title, {
    x: MARGIN_X,
    y: 1.55,
    w: 9.4,
    h: 1.1,
    fontFace: theme.font,
    fontSize: 38,
    bold: true,
    color: WHITE,
    margin: 0,
    breakLine: false,
    fit: "shrink",
  });
  slide.addText(deckSlide.subtitle ?? context.deck.meta.subtitle ?? "", {
    x: MARGIN_X,
    y: 2.75,
    w: 8.7,
    h: 0.8,
    fontFace: theme.font,
    fontSize: 18,
    color: "E5E7EB",
    margin: 0,
    fit: "shrink",
  });
  slide.addText([context.deck.meta.author, context.deck.meta.date].filter(Boolean).join(" | "), {
    x: MARGIN_X,
    y: 6.55,
    w: 8.6,
    h: 0.3,
    fontFace: theme.font,
    fontSize: 10,
    color: "CBD5E1",
    margin: 0,
  });
}

function renderSectionSlide(slide: Slide, deckSlide: DeckSlide, context: RenderContext): void {
  const { theme, pptx } = context;
  addHeaderAccent(slide, context);
  slide.addShape(pptx.ShapeType.rect, {
    x: 0,
    y: 2.35,
    w: SLIDE_W,
    h: 1.6,
    fill: { color: theme.primaryColor },
    line: { color: theme.primaryColor },
  });
  slide.addText(deckSlide.title ?? "Section", {
    x: MARGIN_X,
    y: 2.55,
    w: 10.6,
    h: 0.7,
    fontFace: theme.font,
    fontSize: 30,
    bold: true,
    color: WHITE,
    margin: 0,
    fit: "shrink",
  });
  slide.addText(deckSlide.subtitle ?? "", {
    x: MARGIN_X,
    y: 3.28,
    w: 9.8,
    h: 0.4,
    fontFace: theme.font,
    fontSize: 14,
    color: "E5E7EB",
    margin: 0,
    fit: "shrink",
  });
}

function renderBulletsSlide(slide: Slide, deckSlide: DeckSlide, context: RenderContext): void {
  addTitle(slide, deckSlide.title ?? "Key Points", context);
  addBullets(slide, deckSlide.bullets ?? [], 0.95, 1.55, 11.7, context);
}

function renderTwoColumnSlide(slide: Slide, deckSlide: DeckSlide, context: RenderContext): void {
  const { theme, pptx } = context;
  addTitle(slide, deckSlide.title ?? "Two Column", context);
  const panels = [
    { block: deckSlide.left, x: MARGIN_X },
    { block: deckSlide.right, x: 6.85 },
  ];

  panels.forEach(({ block, x }, index) => {
    slide.addShape(pptx.ShapeType.roundRect, {
      x,
      y: 1.45,
      w: 5.85,
      h: 4.95,
      rectRadius: 0.08,
      fill: { color: index === 0 ? "F8FAFC" : "EFF6FF" },
      line: { color: index === 0 ? "E5E7EB" : theme.accentColor, transparency: index === 0 ? 0 : 35 },
    });
    slide.addText(block?.heading ?? "Column", {
      x: x + 0.35,
      y: 1.75,
      w: 5.1,
      h: 0.35,
      fontFace: theme.font,
      fontSize: 17,
      bold: true,
      color: theme.primaryColor,
      margin: 0,
    });
    addBullets(slide, block?.bullets ?? [], x + 0.48, 2.35, 4.95, context, 14);
  });
}

function renderComparisonSlide(slide: Slide, deckSlide: DeckSlide, context: RenderContext): void {
  const { theme, pptx } = context;
  addTitle(slide, deckSlide.title ?? "Comparison", context);
  const columns = Array.isArray(deckSlide.columns) ? deckSlide.columns : [];
  const width = Math.min(3.75, 11.8 / Math.max(columns.length, 1));
  const startX = (SLIDE_W - width * columns.length) / 2;

  columns.forEach((column, index) => {
    const x = startX + index * width;
    const name = typeof column === "string" ? column : column.name;
    const pros = typeof column === "string" ? [] : column.pros ?? [];
    const cons = typeof column === "string" ? [] : column.cons ?? [];
    slide.addShape(pptx.ShapeType.roundRect, {
      x,
      y: 1.45,
      w: width - 0.18,
      h: 4.95,
      rectRadius: 0.08,
      fill: { color: index === columns.length - 1 ? "EFF6FF" : "F8FAFC" },
      line: { color: index === columns.length - 1 ? theme.accentColor : "E5E7EB" },
    });
    slide.addText(name, {
      x: x + 0.24,
      y: 1.72,
      w: width - 0.66,
      h: 0.35,
      fontFace: theme.font,
      fontSize: 15,
      bold: true,
      color: theme.primaryColor,
      margin: 0,
      fit: "shrink",
    });
    addLabelledList(slide, "Works well", pros, x + 0.24, 2.25, width - 0.62, context, theme.accentColor);
    addLabelledList(slide, "Tradeoffs", cons, x + 0.24, 4.2, width - 0.62, context, theme.mutedColor ?? "64748B");
  });
}

function renderChartSlide(slide: Slide, deckSlide: DeckSlide, context: RenderContext): void {
  const { theme, pptx } = context;
  addTitle(slide, deckSlide.title ?? "Chart", context);

  if (!deckSlide.chart) {
    addBullets(slide, deckSlide.bullets ?? ["Chart data is missing from this slide."], 0.95, 1.75, 11.3, context);
    return;
  }

  const chartType = deckSlide.chart.type === "line"
    ? pptx.ChartType.line
    : deckSlide.chart.type === "pie"
      ? pptx.ChartType.pie
      : deckSlide.chart.type === "doughnut"
        ? pptx.ChartType.doughnut
        : pptx.ChartType.bar;

  const data = deckSlide.chart.series.map((series) => ({
    name: series.name,
    labels: deckSlide.chart?.categories ?? [],
    values: series.values,
  }));

  slide.addChart(chartType, data, {
    x: 1.05,
    y: 1.55,
    w: 11.2,
    h: 4.85,
    showLegend: true,
    showTitle: false,
    catAxisLabelFontFace: theme.font,
    valAxisLabelFontFace: theme.font,
    valAxisLabelColor: TEXT_COLOR,
    catAxisLabelColor: TEXT_COLOR,
    showValue: false,
    chartColors: [theme.accentColor, theme.primaryColor, theme.secondaryAccentColor ?? "7C3AED"],
  });
}

function renderQuoteSlide(slide: Slide, deckSlide: DeckSlide, context: RenderContext): void {
  const { theme, pptx } = context;
  addHeaderAccent(slide, context);
  slide.addShape(pptx.ShapeType.rect, {
    x: 0.92,
    y: 1.3,
    w: 0.1,
    h: 4.65,
    fill: { color: theme.accentColor },
    line: { color: theme.accentColor },
  });
  slide.addText(deckSlide.quote ?? deckSlide.title ?? "Quote", {
    x: 1.28,
    y: 1.45,
    w: 10.6,
    h: 2.4,
    fontFace: theme.font,
    fontSize: 27,
    bold: true,
    color: theme.primaryColor,
    margin: 0,
    fit: "shrink",
  });
  slide.addText(deckSlide.attribution ?? deckSlide.subtitle ?? "", {
    x: 1.3,
    y: 4.15,
    w: 8.6,
    h: 0.4,
    fontFace: theme.font,
    fontSize: 13,
    color: theme.mutedColor ?? "64748B",
    margin: 0,
  });
}

function renderClosingSlide(slide: Slide, deckSlide: DeckSlide, context: RenderContext): void {
  renderSectionSlide(slide, deckSlide, context);
  addBullets(slide, deckSlide.bullets ?? [], 1.05, 4.35, 10.9, context, 12);
}

function renderAgendaSlide(slide: Slide, deckSlide: DeckSlide, context: RenderContext): void {
  const { theme, pptx } = context;
  addTitle(slide, deckSlide.title ?? "Agenda", context);
  const sections = deckSlide.sections ?? [];
  const width = 11.8 / Math.max(sections.length, 1);
  sections.forEach((section, index) => {
    const x = MARGIN_X + index * width;
    slide.addShape(pptx.ShapeType.roundRect, {
      x,
      y: 1.55,
      w: width - 0.22,
      h: 4.85,
      rectRadius: 0.08,
      fill: { color: "F8FAFC" },
      line: { color: "E5E7EB" },
    });
    slide.addText(section.label, {
      x: x + 0.24,
      y: 1.82,
      w: width - 0.7,
      h: 0.3,
      fontFace: theme.font,
      fontSize: 15,
      bold: true,
      color: theme.accentColor,
      margin: 0,
      fit: "shrink",
    });
    addBullets(slide, section.items, x + 0.32, 2.35, width - 0.78, context, 11);
  });
}

function renderFlowSlide(slide: Slide, deckSlide: DeckSlide, context: RenderContext): void {
  const { theme, pptx } = context;
  addTitle(slide, deckSlide.title ?? "Flow", context);
  const steps = normalizeSteps(deckSlide.steps ?? []);
  const width = 11.85 / Math.max(steps.length, 1);

  steps.forEach((step, index) => {
    const x = MARGIN_X + index * width;
    slide.addShape(pptx.ShapeType.roundRect, {
      x,
      y: 2.25,
      w: width - 0.22,
      h: 1.65,
      rectRadius: 0.08,
      fill: { color: index % 2 === 0 ? "EFF6FF" : "F8FAFC" },
      line: { color: index % 2 === 0 ? theme.accentColor : "E5E7EB", transparency: 20 },
    });
    slide.addText(step.label, {
      x: x + 0.16,
      y: 2.48,
      w: width - 0.55,
      h: 0.33,
      fontFace: theme.font,
      fontSize: 12,
      bold: true,
      color: theme.primaryColor,
      align: "center",
      margin: 0,
      fit: "shrink",
    });
    slide.addText(step.description ?? "", {
      x: x + 0.18,
      y: 2.95,
      w: width - 0.58,
      h: 0.55,
      fontFace: theme.font,
      fontSize: 8.5,
      color: theme.mutedColor ?? "64748B",
      align: "center",
      margin: 0.02,
      fit: "shrink",
    });
    if (index < steps.length - 1) {
      slide.addShape(pptx.ShapeType.rightArrow, {
        x: x + width - 0.32,
        y: 2.82,
        w: 0.26,
        h: 0.28,
        fill: { color: theme.accentColor, transparency: 12 },
        line: { color: theme.accentColor, transparency: 100 },
      });
    }
  });
}

function renderTableSlide(slide: Slide, deckSlide: DeckSlide, context: RenderContext): void {
  const { theme } = context;
  addTitle(slide, deckSlide.title ?? "Table", context);
  const columns = Array.isArray(deckSlide.columns) ? deckSlide.columns.filter((column): column is string => typeof column === "string") : [];
  const rows = deckSlide.rows ?? [];
  const tableRows: PptxTableCell[][] = [
    columns.map((column) => ({ text: column, options: { bold: true, color: WHITE, fill: { color: theme.primaryColor } } })),
    ...rows.map((row) => row.map((cell) => ({ text: cell, options: { color: TEXT_COLOR, fill: { color: "F8FAFC" } } }))),
  ];

  slide.addTable(tableRows, {
    x: MARGIN_X,
    y: 1.45,
    w: 12.05,
    h: 4.95,
    border: { color: "E5E7EB", width: 1 },
    margin: 0.08,
    fontFace: theme.font,
    fontSize: rows.length > 6 ? 8.5 : 10,
    valign: "mid",
    fit: "shrink",
  });
}

function renderArchitectureSlide(slide: Slide, deckSlide: DeckSlide, context: RenderContext): void {
  const { theme, pptx } = context;
  addTitle(slide, deckSlide.title ?? "Architecture", context);
  const nodes = deckSlide.nodes ?? [];
  const columns = 3;
  const cellW = 3.55;
  const cellH = 0.88;
  const startX = 1.15;
  const startY = 1.35;

  nodes.slice(0, 12).forEach((node, index) => {
    const col = index % columns;
    const row = Math.floor(index / columns);
    const x = startX + col * 4.05;
    const y = startY + row * 1.18;
    slide.addShape(pptx.ShapeType.roundRect, {
      x,
      y,
      w: cellW,
      h: cellH,
      rectRadius: 0.06,
      fill: { color: groupColor(node.group, theme) },
      line: { color: theme.accentColor, transparency: 52 },
    });
    slide.addText(node.label, {
      x: x + 0.14,
      y: y + 0.12,
      w: cellW - 0.28,
      h: cellH - 0.15,
      fontFace: theme.font,
      fontSize: 8.5,
      bold: true,
      color: theme.primaryColor,
      align: "center",
      valign: "mid",
      margin: 0.02,
      fit: "shrink",
      breakLine: false,
    });
  });
}

function renderCodeSlide(slide: Slide, deckSlide: DeckSlide, context: RenderContext): void {
  const { theme, pptx } = context;
  addTitle(slide, deckSlide.title ?? "Code", context);
  slide.addText(deckSlide.language ?? "code", {
    x: 0.82,
    y: 1.34,
    w: 2.4,
    h: 0.22,
    fontFace: theme.font,
    fontSize: 8.5,
    color: theme.accentColor,
    bold: true,
    margin: 0,
  });
  slide.addShape(pptx.ShapeType.roundRect, {
    x: 0.78,
    y: 1.62,
    w: 11.78,
    h: 4.78,
    rectRadius: 0.05,
    fill: { color: "0F172A" },
    line: { color: "1E293B" },
  });
  slide.addText(deckSlide.code ?? "", {
    x: 1.05,
    y: 1.9,
    w: 11.22,
    h: 4.15,
    fontFace: "Cascadia Mono",
    fontSize: 10,
    color: "E2E8F0",
    margin: 0.02,
    fit: "shrink",
  });
}

function renderGaugeSlide(slide: Slide, deckSlide: DeckSlide, context: RenderContext): void {
  const { theme, pptx } = context;
  addTitle(slide, deckSlide.title ?? "Check-In", context);
  const gauge = deckSlide.gauge;
  const value = Math.max(0, Math.min(100, gauge?.value ?? 0));
  const barX = 1.4;
  const barY = 3.55;
  const barW = 10.4;

  slide.addText(gauge?.question ?? "", {
    x: 1.35,
    y: 1.75,
    w: 10.6,
    h: 0.7,
    fontFace: theme.font,
    fontSize: 20,
    bold: true,
    color: theme.primaryColor,
    align: "center",
    margin: 0,
    fit: "shrink",
  });
  slide.addShape(pptx.ShapeType.roundRect, {
    x: barX,
    y: barY,
    w: barW,
    h: 0.45,
    rectRadius: 0.12,
    fill: { color: "E5E7EB" },
    line: { color: "E5E7EB" },
  });
  slide.addShape(pptx.ShapeType.roundRect, {
    x: barX,
    y: barY,
    w: barW * (value / 100),
    h: 0.45,
    rectRadius: 0.12,
    fill: { color: theme.accentColor },
    line: { color: theme.accentColor },
  });
  slide.addText(gauge?.displayValue ?? `${value}%`, {
    x: barX + barW * (value / 100) - 0.45,
    y: barY - 0.62,
    w: 0.9,
    h: 0.35,
    fontFace: theme.font,
    fontSize: 16,
    bold: true,
    color: theme.accentColor,
    align: "center",
    margin: 0,
  });
  slide.addText(gauge?.minLabel ?? "Low", {
    x: barX,
    y: barY + 0.7,
    w: 3.1,
    h: 0.25,
    fontFace: theme.font,
    fontSize: 10,
    color: theme.mutedColor ?? "64748B",
    margin: 0,
  });
  slide.addText(gauge?.maxLabel ?? "High", {
    x: barX + barW - 3.1,
    y: barY + 0.7,
    w: 3.1,
    h: 0.25,
    fontFace: theme.font,
    fontSize: 10,
    color: theme.mutedColor ?? "64748B",
    align: "right",
    margin: 0,
  });
}

function renderJourneySlide(slide: Slide, deckSlide: DeckSlide, context: RenderContext): void {
  renderFlowSlide(slide, { ...deckSlide, steps: deckSlide.stages ?? [] }, context);
}

function renderDemoSlide(slide: Slide, deckSlide: DeckSlide, context: RenderContext): void {
  addTitle(slide, deckSlide.title ?? "Demo", context);
  addBullets(slide, normalizeSteps(deckSlide.steps ?? []).map((step) => step.label), 0.95, 1.55, 7.6, context, 11.5);
  if (deckSlide.expectedOutcome) {
    const { theme, pptx } = context;
    slide.addShape(pptx.ShapeType.roundRect, {
      x: 8.9,
      y: 1.85,
      w: 3.2,
      h: 2.25,
      rectRadius: 0.08,
      fill: { color: "EFF6FF" },
      line: { color: theme.accentColor, transparency: 30 },
    });
    slide.addText("Expected outcome", {
      x: 9.18,
      y: 2.12,
      w: 2.65,
      h: 0.25,
      fontFace: theme.font,
      fontSize: 10,
      bold: true,
      color: theme.accentColor,
      margin: 0,
    });
    slide.addText(deckSlide.expectedOutcome, {
      x: 9.18,
      y: 2.55,
      w: 2.6,
      h: 1.1,
      fontFace: theme.font,
      fontSize: 11,
      color: theme.primaryColor,
      margin: 0,
      fit: "shrink",
    });
  }
}

function addTitle(slide: Slide, title: string, context: RenderContext): void {
  const { theme } = context;
  addHeaderAccent(slide, context);
  slide.addText(title, {
    x: MARGIN_X,
    y: 0.55,
    w: 10.8,
    h: 0.55,
    fontFace: theme.font,
    fontSize: 23,
    bold: true,
    color: theme.primaryColor,
    margin: 0,
    fit: "shrink",
  });
}

function addHeaderAccent(slide: Slide, context: RenderContext): void {
  const { theme, pptx } = context;
  slide.addShape(pptx.ShapeType.rect, {
    x: 0,
    y: 0,
    w: SLIDE_W,
    h: 0.14,
    fill: { color: theme.accentColor },
    line: { color: theme.accentColor },
  });
}

function addBullets(
  slide: Slide,
  bullets: string[],
  x: number,
  y: number,
  w: number,
  context: RenderContext,
  fontSize = 15,
): void {
  const { theme } = context;
  bullets.slice(0, 8).forEach((bullet, index) => {
    slide.addText(bullet, {
      x,
      y: y + index * 0.56,
      w,
      h: 0.34,
      fontFace: theme.font,
      fontSize,
      color: TEXT_COLOR,
      bullet: { indent: 14 },
      margin: 0.02,
      fit: "shrink",
    });
  });
}

function addLabelledList(
  slide: Slide,
  label: string,
  items: string[],
  x: number,
  y: number,
  w: number,
  context: RenderContext,
  labelColor: string,
): void {
  const { theme } = context;
  slide.addText(label, {
    x,
    y,
    w,
    h: 0.25,
    fontFace: theme.font,
    fontSize: 8.5,
    bold: true,
    color: labelColor,
    margin: 0,
  });
  items.slice(0, 5).forEach((item, index) => {
    slide.addText(item, {
      x,
      y: y + 0.35 + index * 0.28,
      w,
      h: 0.22,
      fontFace: theme.font,
      fontSize: 8.5,
      color: TEXT_COLOR,
      bullet: { indent: 8 },
      margin: 0,
      fit: "shrink",
    });
  });
}

function addSlideNumber(slide: Slide, context: RenderContext): void {
  const { theme } = context;
  slide.addText(`${context.slideNumber}/${context.totalSlides}`, {
    x: 12.15,
    y: 7.02,
    w: 0.55,
    h: 0.18,
    fontFace: theme.font,
    fontSize: 8,
    color: theme.mutedColor ?? "64748B",
    align: "right",
    margin: 0,
  });
}

function addSpeakerNotes(slide: Slide, deckSlide: DeckSlide, references: Reference[]): void {
  const notes: string[] = [];
  if (deckSlide.notes) {
    notes.push(deckSlide.notes);
  }
  if (deckSlide.speakerPhrases?.length) {
    notes.push("Speaker phrases:", ...deckSlide.speakerPhrases.map((phrase) => `- ${phrase}`));
  }
  if (deckSlide.sourceRefs?.length) {
    const referenceLines = deckSlide.sourceRefs.map((id) => {
      const reference = references.find((item) => item.id === id);
      return reference ? `- ${reference.title}${reference.url ? ` (${reference.url})` : ""}` : `- ${id}`;
    });
    notes.push("Sources:", ...referenceLines);
  }

  if (notes.length > 0) {
    slide.addNotes(notes.join("\n"));
  }
}

function normalizeTheme(theme: DeckTheme): RenderContext["theme"] {
  return {
    ...theme,
    font: theme.font,
    primaryColor: normalizeHex(theme.primaryColor),
    accentColor: normalizeHex(theme.accentColor),
    backgroundColor: normalizeHex(theme.backgroundColor),
    secondaryAccentColor: theme.secondaryAccentColor ? normalizeHex(theme.secondaryAccentColor) : undefined,
    mutedColor: theme.mutedColor ? normalizeHex(theme.mutedColor) : undefined,
  };
}

function normalizeHex(value: string): string {
  return value.replace(/^#/, "").toUpperCase();
}

function normalizeSteps(steps: FlowStep[] | string[]): FlowStep[] {
  return steps.map((step) => (typeof step === "string" ? { label: step } : step));
}

function groupColor(group: string | undefined, theme: RenderContext["theme"]): string {
  switch (group) {
    case "input":
      return "FEF3C7";
    case "data":
      return "DCFCE7";
    case "api":
      return "E0E7FF";
    case "consumer":
      return "FCE7F3";
    case "ui":
      return "F3E8FF";
    default:
      return theme.backgroundColor === WHITE ? "F8FAFC" : WHITE;
  }
}