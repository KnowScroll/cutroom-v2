// Types of engine/prompt_example.mjs for the TypeScript tests; the engine itself is plain JS.
export interface TemplateAdds {
  onewhy?: boolean;
  journey?: boolean;
  charts?: boolean;
  view?: boolean;
  ink?: boolean;
  /** the template's own "## example", read by templateExample */
  example?: TemplateExample | null | undefined;
  /** the template's beats, required beats and "steps:" beats */
  names?: BeatLists | undefined;
}
export interface BeatLists {
  beats?: string[];
  required?: string[];
  steps?: string[];
}
export interface ExampleAsset {
  id: string;
  kind: string;
  description: string;
  w?: number;
  h?: number;
  animated: boolean;
  params: unknown[];
  states: Record<string, unknown>[];
  look3d?: Record<string, unknown>;
  size?: number[];
  parts?: string[];
}
export interface TemplateExample {
  style: {
    name: string;
    description: string;
    palette: Record<string, string>;
    font: string;
    backgrounds: { name: string }[];
  };
  /** one asset, or a list of two (a 3D template: the host, then the subject) */
  asset: ExampleAsset | ExampleAsset[];
  shot: {
    idea: string;
    background: string;
    uses: string[];
    demo: Record<string, string>;
    /** left out in a 3D example */
    carry?: unknown[];
    sfx: unknown[];
  };
}
/** A template's "## example" text as the plan's example; null when it has none, throws with the template's name when it is not valid. */
export function templateExample(name: string, text: string | undefined): TemplateExample | null;
/** What the template's own plan checks say about a plan made of its example alone; empty when it passes. */
export function exampleErrors(example: TemplateExample, checks?: Record<string, string>): string[];
/** The beat names a "story: one why" template uses; null for breakdown-explainer's (the text stays as it is). */
export function beatNames(names?: BeatLists): { first: string; last: string; steps: string[]; after: string[]; beats: string[] } | null;
/** Replace named lines of a prompt; throws when one is missing or there twice. */
export function swapText(name: string, text: string, pairs: [string, string | null][]): string;
/** A step's prompt as the template's checks want it; unchanged when none of them is on. */
export function promptFor(step: string, text: string, on?: TemplateAdds | null): string;
/** A section of templates/_base.md without the lines "drawing: ink" forbids. */
export function baseFor(key: string, text: string, on?: TemplateAdds | null): string;
