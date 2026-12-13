import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { mkdir, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { report } from '../engine/cost_report.mjs';
import { PRICES, llmBody, llmHttpError, llmUsd, resolveLlm } from '../engine/llm.mjs';
import { parseConfig } from '../src/config.ts';
import { runCut, type RunCutOptions } from '../src/engine.ts';
import { createM3 } from '../src/minimax.ts';
import { sseEvent, startFakeMiniMax, streamBody, type Step } from './fixtures/fake-minimax.ts';

const repo = path.resolve(import.meta.dirname, '..');
const DEEPSEEK = 'deepseek/deepseek-v4.1-flash-1017';
const KEY = 'sk-or-fake-key-1a2b3c4d5e';
const fakeEngine = path.join(import.meta.dirname, 'fixtures', 'fake-engine.mjs');
const req = { step: 'test', system: 'sys', messages: [{ role: 'user' as const, content: 'hi' }] };
const fast = { retryWaitsMs: [5, 5, 5], quotaRecheckMs: 5 };
const usage = { input_tokens: 1000, cache_read_input_tokens: 500, output_tokens: 200 };
const ok: Step = { kind: 'stream', chunks: ['Hel', 'lo'], usage };
const router = resolveLlm({ CUTROOM_LLM_MODEL: DEEPSEEK });
const pinned = resolveLlm({ CUTROOM_LLM_MODEL: DEEPSEEK, CUTROOM_LLM_PROVIDER: 'deepseek' });

const temps: string[] = [];
process.on('exit', () => {
  for (const d of temps) rmSync(d, { recursive: true, force: true });
});

async function withServer<T>(
  script: Step[],
  run: (
    url: string,
    requests: Awaited<ReturnType<typeof startFakeMiniMax>>['requests'],
  ) => Promise<T>,
): Promise<T> {
  const fake = await startFakeMiniMax(script);
  try {
    return await run(fake.url, fake.requests);
  } finally {
    await fake.close();
  }
}

await test('unset is MiniMax-M3 exactly as before, down to the request bytes', async () => {
  const llm = resolveLlm({});
  assert.equal(llm.model, 'MiniMax-M3');
  assert.equal(llm.url, 'https://api.minimax.io/anthropic/v1/messages');
  assert.equal(llm.keyName, 'MINIMAX_API_KEY');
  assert.deepEqual(llm.price, { in: 0.3, cached: 0.06, out: 1.2 });
  const wire =
    '{"model":"MiniMax-M3","max_tokens":64000,"thinking":{"type":"disabled"},"system":"sys","messages":[{"role":"user","content":"hi"}],"stream":true}';
  assert.equal(JSON.stringify(llmBody(llm, req)), wire);
  await withServer([ok], async (url, requests) => {
    await createM3({ apiKey: 'k', endpoint: url, ...fast })({ ...req });
    const sent = requests[0];
    assert.ok(sent);
    assert.equal(sent.raw, wire);
    assert.equal(sent.authorization, 'Bearer k');
  });
});

await test('an OpenRouter model: URL, key, body and headers', async () => {
  assert.equal(router.url, 'https://openrouter.ai/api/v1/messages');
  assert.equal(router.keyName, 'OPENROUTER_API_KEY');
  assert.equal(router.provider, null);
  await withServer([ok], async (url, requests) => {
    const m3 = createM3({ apiKey: KEY, llm: router, endpoint: url, ...fast });
    await m3({ ...req, maxTokens: 123, effort: 'high' });
    const sent = requests[0];
    assert.ok(sent);
    assert.equal(sent.authorization, `Bearer ${KEY}`);
    assert.equal(sent.headers['content-type'], 'application/json');
    assert.deepEqual(sent.body, {
      model: DEEPSEEK,
      max_tokens: 123,
      thinking: { type: 'adaptive' },
      output_config: { effort: 'high' },
      system: 'sys',
      messages: [{ role: 'user', content: 'hi' }],
      stream: true,
    });
  });
  await withServer([ok], async (url, requests) => {
    await createM3({ apiKey: KEY, llm: router, endpoint: url })({ ...req });
    const body = requests[0]?.body as { thinking: unknown; provider?: unknown };
    assert.deepEqual(body.thinking, { type: 'disabled' });
    assert.equal(body.provider, undefined, 'no provider unless one is pinned');
  });
});

await test('a pinned provider is sent with no fallback', async () => {
  assert.equal(pinned.provider, 'deepseek');
  await withServer([ok], async (url, requests) => {
    await createM3({ apiKey: KEY, llm: pinned, endpoint: url })({ ...req });
    const body = requests[0]?.body as Record<string, unknown>;
    assert.deepEqual(body['provider'], { only: ['deepseek'], allow_fallbacks: false });
    assert.equal(body['model'], DEEPSEEK);
  });
});

await test('image blocks reach an OpenRouter request unchanged', async () => {
  const image = {
    type: 'image' as const,
    source: { type: 'base64' as const, media_type: 'image/jpeg', data: 'AAAA' },
  };
  await withServer([ok], async (url, requests) => {
    await createM3({ apiKey: KEY, llm: router, endpoint: url })({
      ...req,
      messages: [{ role: 'user', content: [{ type: 'text', text: 'look' }, image] }],
    });
    const body = requests[0]?.body as { messages: unknown };
    assert.deepEqual(body.messages, [
      { role: 'user', content: [{ type: 'text', text: 'look' }, image] },
    ]);
  });
});

await test('cost: the real figure of the call wins; otherwise the table, cached tokens priced once', async () => {
  const table = (1000 * 0.15 + 500 * 0.003 + 200 * 0.6) / 1e6;
  await withServer([ok], async (url) => {
    const r = await createM3({ apiKey: KEY, llm: router, endpoint: url })({ ...req });
    assert.ok(Math.abs(r.usd - table) < 1e-12);
    assert.deepEqual(r.usage, { input: 1000, cached: 500, output: 200, thinking: 0 });
  });
  const withCost: Step = { kind: 'stream', chunks: ['x'], usage: { ...usage, cost: 0.00123 } };
  await withServer([withCost], async (url) => {
    const r = await createM3({ apiKey: KEY, llm: router, endpoint: url })({ ...req });
    assert.equal(r.usd, 0.00123);
  });
  assert.equal(llmUsd(router, { input: 1e6, cached: 1e6, output: 1e6 }), 0.15 + 0.003 + 0.6);
  assert.equal(PRICES[DEEPSEEK]?.cached, 0.003);
});

await test('a keep-alive comment and the provider in the stream are handled', async () => {
  const parts = streamBody(['Hi'], usage);
  parts.splice(1, 0, ': OPENROUTER PROCESSING\n\n', ': OPENROUTER PROCESSING\n\n');
  parts[0] = parts[0]?.replace('"model":"MiniMax-M3"', '"model":"x","provider":"DeepSeek"') ?? '';
  await withServer([{ kind: 'raw', parts }], async (url) => {
    const r = await createM3({ apiKey: KEY, llm: router, endpoint: url, ...fast })({ ...req });
    assert.equal(r.text, 'Hi');
    assert.equal(r.provider, 'DeepSeek');
  });
});

await test('an error event in the middle of a stream is an OpenRouter error, retried like any 200 error', async () => {
  const parts = streamBody(['Hi'], usage).slice(0, 4);
  parts.push(
    sseEvent('error', { type: 'error', error: { type: 'api_error', message: 'upstream died' } }),
  );
  await withServer([{ kind: 'raw', parts }, ok], async (url, requests) => {
    const logs: string[] = [];
    const r = await createM3({
      apiKey: KEY,
      llm: router,
      endpoint: url,
      ...fast,
      log: (l) => logs.push(l),
    })({ ...req });
    assert.equal(r.text, 'Hello');
    assert.equal(requests.length, 2);
    assert.match(logs.join('\n'), /OpenRouter HTTP 200/);
  });
  await withServer([{ kind: 'raw', parts }], async (url) => {
    await assert.rejects(
      createM3({ apiKey: KEY, llm: router, endpoint: url, ...fast })({ ...req }),
      /OpenRouter HTTP 200.*upstream died/,
    );
  });
});

await test('402 stops at once with a message that names OpenRouter and credits; 429 is retried', async () => {
  const broke: Step = {
    kind: 'http',
    status: 402,
    body: '{"error":{"message":"Insufficient credits","code":402}}',
  };
  await withServer([broke, ok], async (url, requests) => {
    await assert.rejects(
      createM3({ apiKey: KEY, llm: router, endpoint: url, ...fast })({ ...req }),
      (e: unknown) =>
        e instanceof Error &&
        /OpenRouter HTTP 402: out of credits/.test(e.message) &&
        !/MiniMax/.test(e.message),
    );
    assert.equal(requests.length, 1);
  });
  const busy: Step = { kind: 'http', status: 429, body: '{"error":{"message":"rate limited"}}' };
  await withServer([busy, ok], async (url, requests) => {
    const r = await createM3({ apiKey: KEY, llm: router, endpoint: url, ...fast })({ ...req });
    assert.equal(r.text, 'Hello');
    assert.equal(requests.length, 2);
  });
});

await test('the MiniMax quota wait (2056) is MiniMax only', async () => {
  const body = '{"error":{"message":"usage limit exceeded (2056)"}}';
  const quota: Step = { kind: 'http', status: 429, body };
  await withServer([quota, quota, ok], async (url, requests) => {
    const r = await createM3({ apiKey: 'k', endpoint: url, ...fast, retryWaitsMs: [] })({ ...req });
    assert.equal(r.text, 'Hello');
    assert.equal(requests.length, 3);
  });
  await withServer([quota, ok], async (url, requests) => {
    await assert.rejects(
      createM3({ apiKey: KEY, llm: router, endpoint: url, ...fast, retryWaitsMs: [] })({ ...req }),
      /OpenRouter HTTP 429/,
    );
    assert.equal(requests.length, 1);
  });
  assert.equal(llmHttpError(router, 429, body).quota, false);
});

await test('the key is never in an OpenRouter error or log, even when the server echoes it', async () => {
  const echo: Step = { kind: 'http', status: 401, body: `{"error":"bad key ${KEY}"}` };
  await withServer([{ kind: 'reset' }, echo], async (url) => {
    const logs: string[] = [];
    const err = await createM3({
      apiKey: KEY,
      llm: router,
      endpoint: url,
      ...fast,
      log: (l) => logs.push(l),
    })({
      ...req,
    }).then(
      () => undefined,
      (e: unknown) => e,
    );
    assert.ok(err instanceof Error);
    assert.match(err.message, /OpenRouter HTTP 401/);
    assert.ok(![err.message, ...logs].some((s) => s.includes(KEY)));
  });
});

await test('settings: wrong values are refused with the setting named', () => {
  assert.throws(
    () => resolveLlm({ CUTROOM_LLM_MODEL: 'gpt5' }),
    /CUTROOM_LLM_MODEL.*not an OpenRouter model id/,
  );
  assert.throws(
    () => resolveLlm({ CUTROOM_LLM_MODEL: 'someone/unpriced-model' }),
    /CUTROOM_LLM_MODEL: no price known for "someone\/unpriced-model"/,
  );
  assert.throws(
    () => resolveLlm({ CUTROOM_LLM_PROVIDER: 'deepseek' }),
    /CUTROOM_LLM_PROVIDER only applies/,
  );
  assert.equal(
    resolveLlm({ CUTROOM_LLM_MODEL: ' ', CUTROOM_LLM_PROVIDER: '' }).model,
    'MiniMax-M3',
  );
});

await test('keys: only the chosen service key is needed, and only it is named', () => {
  assert.throws(
    () => parseConfig({ MINIMAX_API_KEY: 'a', CUTROOM_LLM_MODEL: DEEPSEEK }),
    (e: unknown) => e instanceof Error && e.message === 'missing OPENROUTER_API_KEY',
  );
  assert.throws(
    () => parseConfig({ OPENROUTER_API_KEY: 'a' }),
    (e: unknown) => e instanceof Error && e.message === 'missing MINIMAX_API_KEY',
  );
  const c = parseConfig({
    OPENROUTER_API_KEY: KEY,
    CUTROOM_LLM_MODEL: DEEPSEEK,
    CUTROOM_LLM_PROVIDER: 'deepseek',
  });
  assert.equal(c.llmApiKey, KEY);
  assert.equal(c.minimaxApiKey, undefined);
  assert.equal(c.llm.provider, 'deepseek');
  assert.throws(
    () => parseConfig({ MINIMAX_API_KEY: 'a', CUTROOM_LLM_MODEL: 'x/y' }),
    /no price known/,
  );
});

async function engineSetup(env: Record<string, string>, config?: RunCutOptions['config']) {
  const root = await mkdtemp(path.join(tmpdir(), 'cutroom-llm-'));
  temps.push(root);
  const varDir = path.join(root, 'var');
  const runDir = path.join(varDir, 'runs', 'job1');
  await mkdir(path.join(runDir, 'reel-work'), { recursive: true });
  const briefFile = path.join(runDir, 'brief.txt');
  writeFileSync(briefFile, 'how big is the Sun');
  const opts: RunCutOptions = {
    config: config ?? { varDir, engineEntry: fakeEngine },
    runDir,
    briefFile,
    template: 'kurzgesagt',
    seconds: 45,
    cut: 1,
    voiceModel: 'heygen',
    env,
  };
  return { opts, runDir };
}
const logged = (runDir: string) =>
  JSON.parse(
    readFileSync(path.join(runDir, 'reel-work', 'invocations.log'), 'utf8')
      .trim()
      .split('\n')[0] ?? '{}',
  ) as {
    llm: { model: string | null; provider: string | null };
  };

await test('the harness hands its model and provider to the engine child (and clears a stale one)', async () => {
  const s = await engineSetup({});
  const varDir = path.join(path.dirname(path.dirname(s.runDir)));
  await runCut({ ...s.opts, config: { varDir, engineEntry: fakeEngine, llm: pinned } });
  assert.deepEqual(logged(s.runDir).llm, { model: DEEPSEEK, provider: 'deepseek' });
  const d = await engineSetup({ CUTROOM_LLM_MODEL: 'stale/leftover', CUTROOM_LLM_PROVIDER: 'old' });
  const dv = path.join(path.dirname(path.dirname(d.runDir)));
  await runCut({ ...d.opts, config: { varDir: dv, engineEntry: fakeEngine, llm: resolveLlm({}) } });
  assert.deepEqual(logged(d.runDir).llm, { model: 'MiniMax-M3', provider: '' });
});

await test('interrupted calls are priced with the model that made them, or the reported cost', async () => {
  const price = async (file: object) => {
    const s = await engineSetup({});
    writeFileSync(path.join(s.runDir, 'reel-work', 'calls.json'), JSON.stringify(file));
    const r = await runCut(s.opts);
    if (r.kind !== 'cut') throw new Error('expected a cut');
    return r.cost['earlier attempts']?.usd;
  };
  const call = {
    step: 's',
    input_tokens: 1e6,
    cached: 1e6,
    output_tokens: 1e5,
    thinking: 0,
    seconds: 1,
  };
  const near = (a: number | undefined, b: number): void => {
    assert.ok(a !== undefined && Math.abs(a - b) < 1e-9, String(a));
  };
  near(await price({ calls: [call] }), 0.3 + 0.06 + 0.12);
  near(await price({ model: DEEPSEEK, calls: [call] }), 0.15 + 0.003 + 0.06);
  near(await price({ model: DEEPSEEK, calls: [{ ...call, cost_usd: 0.77 }] }), 0.77);
});

await test('the cost report prices by the summary model and keeps its TOTAL rows', () => {
  const call = {
    step: 'plan',
    input_tokens: 1e6,
    cached: 1e6,
    output_tokens: 1e6,
    thinking: 0,
    seconds: 1,
  };
  const old = report({ brief: 'b', calls: [call] });
  assert.match(old, /^TOTAL MiniMax .*\$1\.5600/m);
  const deep = report({ brief: 'b', model: DEEPSEEK, provider: 'deepseek', calls: [call] });
  assert.match(deep, /^TOTAL OpenRouter .*\$0\.7530/m);
  assert.match(deep.split('\n')[0] ?? '', /deepseek\/deepseek-v4\.1-flash-1017 via deepseek/);
  const reported = report({ brief: 'b', model: DEEPSEEK, calls: [{ ...call, cost_usd: 0.5 }] });
  assert.match(reported, /^TOTAL OpenRouter .*\$0\.5000/m);
  assert.throws(() => report({ brief: 'b', model: 'x/unknown', calls: [call] }), /no price known/);
});

await test('the engine and the harness cannot drift: one definition of model, endpoint and prices', () => {
  const read = (f: string) => readFileSync(path.join(repo, f), 'utf8');
  for (const f of [
    'engine/asset_reel.mjs',
    'engine/cost_report.mjs',
    'src/minimax.ts',
    'src/engine.ts',
    'src/config.ts',
  ]) {
    const text = read(f);
    assert.doesNotMatch(text, /api\.minimax\.io|openrouter\.ai\/api/, `${f} has its own endpoint`);
    assert.doesNotMatch(
      text,
      /MiniMax-M3'|0\.06|1\.20?\b|0\.003/,
      `${f} has its own model or price`,
    );
  }
  assert.doesNotMatch(read('engine/lib.mjs'), /callMiniMax|llmCost|PRICES/);
  assert.match(read('engine/asset_reel.mjs'), /from '\.\/llm\.mjs'/);
  assert.match(read('engine/cost_report.mjs'), /from '\.\/llm\.mjs'/);
  assert.match(read('src/minimax.ts'), /from '\.\.\/engine\/llm\.mjs'/);
  // what the engine reports for a call is what the harness charges for the same tokens
  const call = {
    step: 'plan',
    input_tokens: 1234,
    cached: 567,
    output_tokens: 890,
    thinking: 0,
    seconds: 1,
  };
  for (const llm of [resolveLlm({}), router]) {
    const row = report({ brief: 'b', model: llm.model, calls: [call] }).match(
      /^TOTAL \S+\s+\d+\s+[\d,]+\s+[\d,]+\s+[\d,]+\s+[\d,]+\s+\$([\d.]+)/m,
    );
    const harness = llmUsd(llm, { input: 1234, cached: 567, output: 890 });
    assert.equal(row?.[1], harness.toFixed(4));
  }
});

function engineStart(extra: Record<string, string>, envFile?: string) {
  const dir = mkdtempSync(path.join(tmpdir(), 'cutroom-start-'));
  temps.push(dir);
  const file = path.join(dir, 'env');
  writeFileSync(file, envFile ?? '');
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !/_API_KEY$|^CUTROOM_(LLM|ENV|MINIMAX)/.test(k)),
  );
  return spawnSync(
    process.execPath,
    [path.join(repo, 'engine', 'asset_reel.mjs'), 'a brief', '--out', path.join(dir, 'reel')],
    {
      env: { ...env, CUTROOM_ENV_FILE: file, CUTROOM_VAR: dir, ...extra },
      encoding: 'utf8',
      windowsHide: true,
    },
  );
}

await test('the real engine fails at start for a missing key (naming only that key) and an unpriced model, from the environment or the env file', () => {
  const noKey = engineStart({ CUTROOM_LLM_MODEL: DEEPSEEK, MINIMAX_API_KEY: 'only-minimax' });
  assert.equal(noKey.status, 1);
  assert.match(noKey.stderr, /missing OPENROUTER_API_KEY/);
  assert.doesNotMatch(noKey.stderr, /MINIMAX_API_KEY|only-minimax/);
  const minimax = engineStart({ OPENROUTER_API_KEY: 'only-openrouter' });
  assert.match(minimax.stderr, /missing MINIMAX_API_KEY/);
  assert.doesNotMatch(minimax.stderr, /OPENROUTER_API_KEY|only-openrouter/);
  const keyFromFile = engineStart({}, `CUTROOM_LLM_MODEL=${DEEPSEEK}\nMINIMAX_API_KEY=x\n`);
  assert.match(keyFromFile.stderr, /missing OPENROUTER_API_KEY/);
  const fromEnv = engineStart({ CUTROOM_LLM_MODEL: 'someone/unpriced', OPENROUTER_API_KEY: 'k' });
  assert.equal(fromEnv.status, 1);
  assert.match(fromEnv.stderr, /no price known for "someone\/unpriced"/);
  const fromFile = engineStart({}, 'CUTROOM_LLM_MODEL=someone/in-the-file\nOPENROUTER_API_KEY=k\n');
  assert.equal(fromFile.status, 1);
  assert.match(fromFile.stderr, /no price known for "someone\/in-the-file"/);
  assert.doesNotMatch(fromFile.stderr, /OPENROUTER_API_KEY=k/);
});

await test('real OpenRouter usage shapes: nulls are absent, a null never overwrites, provider and cost survive (#135)', async () => {
  const parts = [
    sseEvent('message_start', {
      type: 'message_start',
      message: {
        id: 'x',
        type: 'message',
        role: 'assistant',
        content: [],
        model: 'deepseek/deepseek-v4.1-flash-1017',
        provider: 'DeepInfra',
        usage: {
          input_tokens: 0,
          output_tokens: 0,
          output_tokens_details: null,
          cache_read_input_tokens: null,
          cache_creation_input_tokens: null,
        },
      },
    }),
    sseEvent('content_block_delta', {
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'text_delta', text: 'Hi' },
    }),
    sseEvent('message_delta', {
      type: 'message_delta',
      delta: { stop_reason: 'end_turn' },
      usage: {
        input_tokens: 41,
        output_tokens: 43,
        output_tokens_details: { thinking_tokens: 0 },
        cache_creation_input_tokens: null,
        cache_read_input_tokens: 5120,
        cost: 0.0000317128,
      },
    }),
    // a later event with nulls must not wipe the numbers
    sseEvent('message_delta', {
      type: 'message_delta',
      delta: { stop_reason: null },
      usage: { input_tokens: null, output_tokens: null, cost: null, output_tokens_details: null },
    }),
  ];
  await withServer([{ kind: 'raw', parts }], async (url) => {
    const r = await createM3({ apiKey: KEY, llm: router, endpoint: url, ...fast })({ ...req });
    assert.equal(r.provider, 'DeepInfra');
    assert.deepEqual(r.usage, { input: 41, cached: 5120, output: 43, thinking: 0 });
    assert.equal(r.usd, 0.0000317128);
  });
  const none: Step = {
    kind: 'raw',
    parts: streamBody(['x'], {}).filter((p) => !p.includes('message_delta')),
  };
  await withServer([none], async (url) => {
    const logs: string[] = [];
    const r = await createM3({ apiKey: KEY, llm: router, endpoint: url, log: (l) => logs.push(l) })(
      { ...req },
    );
    assert.equal(r.usd, 0);
    assert.match(logs.join('\n'), /reported no usage/);
  });
});

await test('the engine reads a conflicting env file the same way the harness resolves it: an empty value wins', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'cutroom-envfile-'));
  temps.push(dir);
  const file = path.join(dir, 'env');
  writeFileSync(file, `CUTROOM_LLM_MODEL=${DEEPSEEK}\nCUTROOM_LLM_PROVIDER=deepinfra/fp8\n`);
  const script =
    "import { loadKeys } from './engine/lib.mjs'; import { resolveLlm } from './engine/llm.mjs';" +
    'const l = resolveLlm(loadKeys().llmEnv); console.log(JSON.stringify([l.model, l.provider]));';
  const resolved = (env: Record<string, string>): unknown => {
    const base = Object.fromEntries(
      Object.entries(process.env).filter(([k]) => !/^CUTROOM_(LLM|MINIMAX)/.test(k)),
    );
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: repo,
      env: { ...base, CUTROOM_ENV_FILE: file, ...env },
      encoding: 'utf8',
      windowsHide: true,
    });
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout) as unknown;
  };
  assert.deepEqual(resolved({}), [DEEPSEEK, 'deepinfra/fp8']);
  assert.deepEqual(resolved({ CUTROOM_LLM_MODEL: 'MiniMax-M3', CUTROOM_LLM_PROVIDER: '' }), [
    'MiniMax-M3',
    null,
  ]);
  assert.deepEqual(resolved({ CUTROOM_LLM_MODEL: '', CUTROOM_LLM_PROVIDER: '' }), [
    'MiniMax-M3',
    null,
  ]);
  assert.deepEqual(resolved({ CUTROOM_LLM_PROVIDER: '' }), [DEEPSEEK, null]);
});

await test('the harness gives the child both settings in all three conflicting-file cases', async () => {
  const cases = [
    { llm: resolveLlm({}), want: { model: 'MiniMax-M3', provider: '' } },
    { llm: router, want: { model: DEEPSEEK, provider: '' } },
    { llm: pinned, want: { model: DEEPSEEK, provider: 'deepseek' } },
  ];
  for (const c of cases) {
    const s = await engineSetup({ CUTROOM_LLM_MODEL: 'file/model', CUTROOM_LLM_PROVIDER: 'file' });
    const varDir = path.dirname(path.dirname(s.runDir));
    await runCut({ ...s.opts, config: { varDir, engineEntry: fakeEngine, llm: c.llm } });
    assert.deepEqual(logged(s.runDir).llm, c.want);
  }
});
