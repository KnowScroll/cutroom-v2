// A process that runs `continue` on one run, for the test that races two of them: prints {"ok":true} or {"error":...}.
import { z } from 'zod';
import { parseConfig } from '../../src/config.ts';
import { continueStills } from '../../src/job.ts';
import { createM3 } from '../../src/minimax.ts';

const Opts = z.object({
  varDir: z.string(),
  engine: z.string(),
  endpoint: z.string(),
  originals: z.string(),
  id: z.string(),
});

const opts = Opts.parse(JSON.parse(process.argv[2] ?? '{}'));
const config = parseConfig({
  MINIMAX_API_KEY: 'test-key',
  CUTROOM_VAR: opts.varDir,
  CUTROOM_ENGINE: opts.engine,
  CUTROOM_VOICE_MODELS: 'heygen,minimax',
});
try {
  await continueStills({
    config,
    id: opts.id,
    m3: createM3({ apiKey: 'test-key', endpoint: opts.endpoint, retryWaitsMs: [] }),
    originalsDir: opts.originals,
  });
  console.log(JSON.stringify({ ok: true }));
} catch (e) {
  console.log(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }));
}
