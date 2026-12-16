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
}
export interface MadeCode {
  code: string | null;
  preview: unknown;
  crafted: boolean;
  errors?: string[];
  /** The code is the simple version made by code. */
  simple?: boolean;
}
export function createMake(deps: MakeDeps): (
  label: string,
  system: string,
  firstUser: string,
  validate: (code: string) => Promise<{
    ok: boolean;
    errors: string[];
    soft?: boolean;
    preview?: unknown;
    /** A kit's own verdict (validateKit): it runs, and the places that cannot be used. */
    runs?: boolean;
    unusable?: { name: string; why: string; used: boolean }[];
  }>,
  craftAsk?: string | null,
  prevCode?: string | null,
  options?: {
    simple?:
      | ((
          errors: string,
          best: { code: string; errors: string[]; a: number } | null,
        ) => Promise<{ code: string; preview?: unknown } | null>)
      | null;
    must?: boolean;
  },
) => Promise<MadeCode>;
