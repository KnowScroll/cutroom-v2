// Types of engine/prompt_example.mjs for the TypeScript tests; the engine itself is plain JS.
export interface TemplateAdds {
  onewhy?: boolean;
  journey?: boolean;
  charts?: boolean;
  view?: boolean;
  ink?: boolean;
}
/** Replace named lines of a prompt; throws when one is missing or there twice. */
export function swapText(name: string, text: string, pairs: [string, string | null][]): string;
/** A step's prompt as the template's checks want it; unchanged when none of them is on. */
export function promptFor(step: string, text: string, on?: TemplateAdds | null): string;
/** A section of templates/_base.md without the lines "drawing: ink" forbids. */
export function baseFor(key: string, text: string, on?: TemplateAdds | null): string;
