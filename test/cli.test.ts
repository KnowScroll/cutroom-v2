import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

await test('cli prints usage and exits 0', () => {
  const result = spawnSync(process.execPath, ['src/cli.ts'], { encoding: 'utf8' });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /^cutroom: /);
  assert.match(result.stdout, /Usage:/);
});

await test('cli refuses --max-seconds 121 before doing any work', () => {
  const result = spawnSync(
    process.execPath,
    ['src/cli.ts', 'make', 'how big is the Sun', '--max-seconds', '121'],
    {
      encoding: 'utf8',
    },
  );
  assert.equal(result.status, 2);
  assert.match(result.stderr, /max_seconds/);
});

await test('cli continue needs a job id', () => {
  const result = spawnSync(process.execPath, ['src/cli.ts', 'continue', 'nonsense'], {
    encoding: 'utf8',
  });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /usage: cutroom continue <id>/);
});

await test('cli make knows --stills (an out-of-range order is still refused first)', () => {
  const result = spawnSync(
    process.execPath,
    ['src/cli.ts', 'make', 'how big is the Sun', '--stills', '--max-seconds', '121'],
    { encoding: 'utf8' },
  );
  assert.equal(result.status, 2);
  assert.match(result.stderr, /max_seconds/);
});
