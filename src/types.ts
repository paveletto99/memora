export type SlideType =
  | "title"
  | "agenda"
  | "section"
  | "bullets"
  | "two_column"
  | "comparison"
  | "chart"
  | "quote"
  | "closing"
  | "flow"
  | "table"
  | "architecture"
  | "code"
  | "sentiment_gauge"
  | "journey"
  | "demo";

export interface DeckTheme {
  font: string;
  primaryColor: string;
  accentColor: string;
  backgroundColor: string;
  secondaryAccentColor?: string;
  mutedColor?: string;
  successColor?: string;
  warningColor?: string;
  dangerColor?: string;
  slideSize?: string;
  visualStyle?: string;
}

export interface DeckMeta {
  title: string;
  subtitle?: string;
  author?: string;
  date?: string;
  audience?: string;
  format?: string;
  duration?: string;
  generatorTarget?: string;
  version?: string;
}

export interface Reference {
  id: string;
  title: string;
  authors?: string;
  year?: number;
  url?: string;
  whyItMatters?: string;
}

export interface TextBlock {
  heading?: string;
  bullets?: string[];
}

export interface AgendaSection {
  label: string;
  items: string[];
}

export interface FlowStep {
  label: string;
  description?: string;
}

export interface ComparisonColumn {
  name: string;
  pros?: string[];
  cons?: string[];
}

export interface ChartSeries {
  name: string;
  values: number[];
}

export interface ChartConfig {
  type?: "bar" | "line" | "pie" | "doughnut";
  categories: string[];
  series: ChartSeries[];
}

export interface GaugeConfig {
  question: string;
  minLabel: string;
  maxLabel: string;
  value: number;
  displayValue?: string;
}

export interface ArchitectureNode {
  id: string;
  label: string;
  group?: string;
}

export interface DeckSlide {
  id?: string;
  day?: number;
  segment?: string;
  type: SlideType;
  title?: string;
  subtitle?: string;
  quote?: string;
  attribution?: string;
  bullets?: string[];
  sections?: AgendaSection[];
  left?: TextBlock;
  right?: TextBlock;
  columns?: ComparisonColumn[] | string[];
  rows?: string[][];
  steps?: FlowStep[] | string[];
  stages?: FlowStep[];
  nodes?: ArchitectureNode[];
  edges?: [string, string][];
  chart?: ChartConfig;
  gauge?: GaugeConfig;
  language?: string;
  code?: string;
  expectedOutcome?: string;
  notes?: string;
  speakerPhrases?: string[];
  sourceRefs?: string[];
}

export interface Deck {
  meta: DeckMeta;
  theme: DeckTheme;
  references?: Reference[];
  slides: DeckSlide[];
}