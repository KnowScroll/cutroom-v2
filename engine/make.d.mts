export interface MakeDeps {
  LOOK_IMAGES: unknown[];
  LOOK_NOTE: string;
  bannedIn: (code: string) => string | null | undefined;
  cannotRun: (errors: string[]) => boolean;
  ckSave: (name: string, data: unknown) => void;
  drawsNothing: (errors: string[]) => boolean;
  extractCode: (text: string) => string;
  img: (dataUrl: string) => unknown;
  log: (line: string) => void;
  m3: (step: string, system: string, messages: unknown[]) => Promise<string>;
  orderErrors: (errors: string[]) => string[];
  prompt: (step: string) => string;
  simplerRequest: (prompt: string, errors: string[], keep: unknown) => string;
}
export interface MadeCode {
  code: string | null;
  preview: unknown;
  crafted: boolean;
  errors?: string[];
}
export function createMake(deps: MakeDeps): (
  label: string,
  system: string,
  firstUser: string,
  validate: (code: string) => Promise<{ ok: boolean; errors: string[]; soft?: boolean; preview?: unknown }>,
  craftAsk?: string | null,
  prevCode?: string | null,
  keep?: unknown,
) => Promise<MadeCode>;
