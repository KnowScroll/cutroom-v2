// The engine's stage (engine/stage_asset.html) in headless Chrome, opened the way the engine's validation browser opens it
// (engine/lib.mjs launchStage with the CPU canvas), so tests call the stage's own functions. validateShot runs a shot through
// the stage's validator with a small kit; stage tests add their shot and asset fixtures here.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Browser, Page } from 'puppeteer-core';
import { z } from 'zod';

declare global {
  interface Window {
    validateShot: (code: string, shot: unknown, tl: unknown, ck: unknown) => unknown;
  }
}

const repo = path.join(import.meta.dirname, '..', '..');

interface EngineStage {
  browser: Browser;
  newPage: () => Promise<Page>;
}
const isEngineLib = (m: unknown): m is { launchStage: (url: string) => Promise<EngineStage> } =>
  typeof m === 'object' && m !== null && 'launchStage' in m && typeof m.launchStage === 'function';

export interface Stage {
  page: Page;
  close: () => Promise<void>;
}

export async function openStage(): Promise<Stage> {
  const lib: unknown = await import(pathToFileURL(path.join(repo, 'engine', 'lib.mjs')).href);
  if (!isEngineLib(lib)) throw new Error('engine/lib.mjs exports no launchStage');
  const url = pathToFileURL(path.join(repo, 'engine', 'stage_asset.html')).href + '?cpu';
  const stage = await lib.launchStage(url);
  return { page: await stage.newPage(), close: () => stage.browser.close() };
}

// A plain kit: a dark gradient with drifting stars, a pill panel, a title, and kurzgesagt's kit.body recipe
// (templates/kurzgesagt.md): the body's disc is the clip and its whole square is filled inside it. kit.tag draws a name or number
// pill with the kit's own pill function, as kurzgesagt's kits do (not through kit.panel): 1.24 x its size wider than its words.
export const KIT = `function makeKit(h) {
  const palette = { bg: '#141a3a', text: '#ffffff', accent: '#ffb000', night: '#0b0f24', ink: '#1a1a2e' };
  const font = (size, weight = 700) => weight + ' ' + size + 'px "Selawik", sans-serif';
  const bg = (ctx, lt) => {
    const g = ctx.createLinearGradient(0, 0, 0, h.H); g.addColorStop(0, '#2c3878'); g.addColorStop(1, '#0b0f24');
    ctx.fillStyle = g; ctx.fillRect(0, 0, h.W, h.H);
    const R = h.rng(5); ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 80; i++) ctx.fillRect(R() * h.W, (R() * h.H + lt * 90) % h.H, 6, 6);
  };
  const pill = (ctx, x, y, w, hgt) => { h.rr(x, y, w, hgt, 0.27 * hgt); ctx.fillStyle = palette.accent; ctx.fill(); };
  const panel = (ctx, x, y, w, hgt) => { h.rr(x, y, w, hgt, 12); ctx.fillStyle = palette.accent; ctx.fill(); };
  const title = (ctx, text, x, y, o = {}) => { ctx.font = font(o.size || 60); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = palette.text; ctx.fillText(text, x, y); };
  const tag = (ctx, text, x, y) => {
    ctx.font = font(42); const w = ctx.measureText(text).width + 1.24 * 42, hgt = 1.62 * 42;
    pill(ctx, x - w / 2, y - hgt / 2, w, hgt);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = palette.ink; ctx.fillText(text, x, y);
  };
  const body = (ctx, x, y, r, o = {}) => {
    ctx.save(); ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI); ctx.clip();
    ctx.fillStyle = o.base || palette.accent; ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
    ctx.restore();
  };
  return { palette, font, bg, panel, title, tag, body };
}`;

// A round body in an 800 x 800 box: kit.body of radius 272 (kurzgesagt's box is 2.94 R wide), so h.asset's scale is R / 272.
export const body = (id: string, colour: string): Asset => ({
  id,
  w: 800,
  h: 800,
  code: `function drawAsset(ctx, p, h, kit) { kit.body(ctx, 0, 0, 272, { base: '${colour}' }); }`,
});

// A character in a 640 x 520 box: a ball of radius 200 with two eyes, in p.colour; it returns its head top and hands.
export const ball: Asset = {
  id: 'ball',
  w: 640,
  h: 520,
  code: `function drawAsset(ctx, p, h, kit) {
    ctx.beginPath(); ctx.arc(0, 20, 200, 0, 2 * Math.PI); ctx.fillStyle = p.colour || '#c8102e'; ctx.fill();
    for (const x of [-70, 70]) { ctx.beginPath(); ctx.arc(x, -20, 34, 0, 2 * Math.PI); ctx.fillStyle = '#ffffff'; ctx.fill(); }
    return { head: [0, -180], handL: [-200, 60], handR: [200, 60] };
  }`,
};

export interface Line {
  who: string;
  text: string;
  start: number;
  end: number;
  words?: { w: string; start: number; end: number }[]; // for h.cue
}
export interface Asset {
  id: string;
  w: number;
  h: number;
  code: string;
  poses?: string[]; // the pose names the asset draws (the stage rejects any other p.pose)
}
export interface Shot {
  code: string;
  start?: number; // 0: the reel's opening shot
  background?: string; // the plan's background name for the shot
  field?: string; // the template's field colour (its checks): turns the unpainted check on
  dur?: number;
  lines?: Line[];
  assets?: Asset[];
  kit?: string;
  ck?: Record<string, unknown>;
  chart?: unknown; // the chart the plan declares for this shot (h.chart draws it)
  stop?: number; // the shot's stop on the journey
  journey?: string[] | undefined; // the Reel's stops (the stage draws them as a strip)
}

const Result = z.object({
  ok: z.boolean(),
  errors: z.array(z.string()),
  kitHoles: z.array(z.string()).optional(),
  still: z.object({ from: z.number(), to: z.number(), gap: z.number() }).nullable().optional(),
});
export type Result = z.infer<typeof Result>;

export async function validateShot(stage: Stage, shot: Shot): Promise<Result> {
  const dur = shot.dur ?? 4;
  const lines = shot.lines ?? [
    { who: 'narrator', text: 'Next to the Sun, the Earth is a speck.', start: 0.3, end: dur - 0.6 },
  ];
  const tl = {
    kit: shot.kit ?? KIT,
    assets: shot.assets ?? [],
    shots: [],
    journey: shot.journey,
    field: shot.field,
  };
  const raw: unknown = await stage.page.evaluate(
    (code, sh, t, ck) => window.validateShot(code, sh, t, ck),
    shot.code,
    {
      dur,
      lines,
      start: shot.start ?? 4,
      chart: shot.chart,
      stop: shot.stop,
      background: shot.background,
    },
    tl,
    shot.ck ?? {},
  );
  return Result.parse(raw);
}

declare global {
  interface Window {
    validateAsset: (code: string, spec: unknown, kitCode: string, ck?: unknown) => unknown;
  }
}

const AssetResult = z.object({ ok: z.boolean(), errors: z.array(z.string()) });

// The stage's validateAsset on one asset drawing: its box, with the template's checks (ck) if any.
export async function validateAsset(
  stage: Stage,
  asset: Asset & { states?: Record<string, unknown>[] },
  kit: string = KIT,
  ck: Record<string, unknown> = {},
): Promise<Result> {
  const raw: unknown = await stage.page.evaluate(
    (code, spec, kitCode, checks) => window.validateAsset(code, spec, kitCode, checks),
    asset.code,
    asset,
    kit,
    ck,
  );
  return AssetResult.parse(raw);
}
