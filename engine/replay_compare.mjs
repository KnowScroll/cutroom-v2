// Replay tool (#157): compare two verdict files, or two prompt snapshots, of the same runs or templates made by two checkouts.
// Exit 1 when something that passed now fails (a replayed item that was ok and is not, a run that replayed and now does not, a prompt
// step that built and now throws). With strict, any change at all exits 1.
import fs from 'node:fs';

// every judged item of a verdict file: key -> { ok, errors }
export function itemsOf(verdict) {
  const m = new Map();
  for (const r of verdict.runs || []) {
    if (r.status !== 'replayed') { m.set(`${r.run}\u0000run`, { run: r.run, template: r.template, part: 'run', ok: false, errors: [`not replayed: ${r.reason}`], gone: true }); continue; }
    const put = (part, x) => m.set(`${r.run}\u0000${part}`, { run: r.run, template: r.template, part, ok: !!x.ok, errors: x.errors || [] });
    put('plan', { ok: !r.plan.errors.length, errors: r.plan.errors });
    if (r.kit) put('kit', r.kit);
    for (const [id, x] of Object.entries(r.assets || {})) put(`asset ${id}`, x);
    for (const [n, x] of Object.entries(r.shots || {})) put(`shot ${n}`, x);
  }
  return m;
}

export function compareVerdicts(a, b) {
  const A = itemsOf(a), B = itemsOf(b), changes = [];
  for (const [k, x] of A) {
    const y = B.get(k);
    if (x.gone) { if (y && !y.gone) changes.push({ ...y, kind: 'now replayed', regression: false }); continue; }
    if (!y) { changes.push({ ...x, kind: 'missing now', regression: x.ok, was: x.errors, errors: [] }); continue; }
    if (y.gone) { changes.push({ ...y, template: x.template, kind: 'no longer replayed', regression: true, was: [] }); continue; }
    const gone = x.errors.filter(e => !y.errors.includes(e)), added = y.errors.filter(e => !x.errors.includes(e));
    if (x.ok === y.ok && !gone.length && !added.length) continue;
    changes.push({ ...y, kind: x.ok && !y.ok ? 'passed, now fails' : !x.ok && y.ok ? 'failed, now passes' : 'messages changed', regression: x.ok && !y.ok, fixed: gone, errors: added });
  }
  for (const [k, y] of B) if (!A.has(k) && !y.gone) changes.push({ ...y, kind: 'new item', regression: !y.ok });
  return changes;
}

export function comparePrompts(a, b) {
  const changes = [], names = [...new Set([...Object.keys(a.templates || {}), ...Object.keys(b.templates || {})])].sort();
  for (const t of names) {
    const x = a.templates?.[t], y = b.templates?.[t];
    if (!x || !y) { changes.push({ template: t, step: '*', kind: x ? 'template removed' : 'template added', regression: false }); continue; }
    for (const s of [...new Set([...Object.keys(x), ...Object.keys(y)])]) {
      const p = x[s], q = y[s];
      if (p === q) continue;
      const threw = v => typeof v === 'string' && v.startsWith('THROWS: ');
      changes.push({ template: t, step: s, kind: p === undefined ? 'step added' : q === undefined ? 'step removed' : threw(q) ? 'now throws' : 'changed', regression: threw(q) && !threw(p ?? ''), before: p ?? '', after: q ?? '' });
    }
  }
  return changes;
}

// the first lines that differ between two request texts, short enough to read
const firstDifference = (p, q) => {
  const A = String(p).split('\n'), B = String(q).split('\n'); let i = 0; while (i < A.length && i < B.length && A[i] === B[i]) i++;
  const cut = s => (s === undefined ? '(end)' : s.length > 140 ? `${s.slice(0, 140)}...` : s);
  return `line ${i + 1}: "${cut(A[i])}" -> "${cut(B[i])}" (${String(p).length} -> ${String(q).length} characters)`;
};

export function compareFiles(fa, fb, { strict = false } = {}) {
  const a = JSON.parse(fs.readFileSync(fa, 'utf8')), b = JSON.parse(fs.readFileSync(fb, 'utf8'));
  if (a.kind !== b.kind) return { exit: 2, text: `cannot compare a ${a.kind} file with a ${b.kind} file` };
  const head = `before ${a.checkout?.sha}${a.checkout?.dirty ? ' (dirty)' : ''}, after ${b.checkout?.sha}${b.checkout?.dirty ? ' (dirty)' : ''}`;
  if (a.kind === 'prompts') {
    const ch = comparePrompts(a, b), lines = [`prompt snapshot, ${head}`];
    const by = new Map(); for (const c of ch) by.set(c.template, [...(by.get(c.template) || []), c]);
    for (const [t, cs] of by) { lines.push(`template ${t}: ${cs.length} step${cs.length === 1 ? '' : 's'} changed`); for (const c of cs) lines.push(`  ${c.step}: ${c.kind}${c.before !== undefined && c.after !== undefined && c.kind === 'changed' ? `, ${firstDifference(c.before, c.after)}` : ''}${c.kind === 'now throws' ? `, ${c.after}` : ''}`); }
    const total = Object.keys(b.templates || {}).length;
    lines.push(by.size ? `${by.size} of ${total} templates changed` : `all ${total} templates byte-identical`);
    const bad = ch.filter(c => c.regression).length;
    return { exit: bad || (strict && ch.length) ? 1 : 0, text: lines.join('\n'), changes: ch };
  }
  const ch = compareVerdicts(a, b), lines = [`replay verdicts, ${head}`];
  for (const c of ch) {
    lines.push(`${c.regression ? 'REGRESSION ' : ''}${c.template || '?'} / ${c.run} / ${c.part}: ${c.kind}`);
    for (const m of c.errors || []) lines.push(`    now: ${m}`);
    for (const m of c.fixed || c.was || []) lines.push(`    was: ${m}`);
  }
  const bad = ch.filter(c => c.regression).length;
  lines.push(ch.length ? `${ch.length} changed, ${bad} that passed and now fail` : 'no verdict changed');
  return { exit: bad || (strict && ch.length) ? 1 : 0, text: lines.join('\n'), changes: ch };
}
