// make(): one step of the model's work (kit, asset or shot): ask, validate, send the errors back once; when both tries are refused a simple version made
// by code takes its place (#191, D31: the last 32 cuts spent up to four tries a shot and still shipped failing ones). Kept out of
// asset_reel.mjs (a script that starts a run when imported) so a test can run it with a stand-in model; the dependencies are passed in.
export function createMake({ LOOK_IMAGES, LOOK_NOTE, bannedIn, cannotRun, ckSave, drawsNothing, extractCode, img, log, m3, orderErrors }) {
  // simple(errors, best): the simple version ({code, preview}, already validated) or null when there is none; best: the refused try that runs ({code, errors, a}), if any; must: the review's note has to be applied, so code
  // that still passes is not kept when its redraw fails (the simple version comes instead)
  async function make(label, system, firstUser, validate, craftAsk, prevCode = null, { simple = null, must = false } = {}) {
  const look = LOOK_IMAGES.length && /^(kit|asset:|shot\d)/.test(label) && !label.endsWith('-rev');
  const messages = [{ role: 'user', content: look ? [{ type: 'text', text: firstUser }, { type: 'text', text: LOOK_NOTE }, ...LOOK_IMAGES] : firstUser }];
  let code = null, res = null, lastRunnable = null, soft = null; // soft: a passing code that stands still, asked once (askStillOnce); never worse than a redraw that fails
  const tries = 2;
  for (let a = 1; a <= tries; a++) {
    const text = await m3(`${label}#${a}`, system, messages);
    const c = extractCode(text), bad = bannedIn(c);
    res = bad ? { ok: false, errors: [`uses the forbidden browser global "${bad}" in code (comments and strings are fine; the page has no ${bad} for you)`] } : await validate(c);
    if (!res.ok) res.errors = orderErrors(res.errors);
    log(`${label} attempt ${a}: ${res.ok ? 'valid' : 'rejected: ' + res.errors.slice(0, 3).join('; ')}`);
    if (res.soft) soft = { code: c, text, res }; // passes every check but stands still: one more try, the retry replaces it only by passing
    else if (!res.ok && soft) { code = soft.code; res = soft.res; messages.push({ role: 'assistant', content: soft.text }); log(`${label}: the retry did not pass; the code that passed (and stands still) is kept`); break; }
    if (res.ok) { code = c; messages.push({ role: 'assistant', content: text }); break; }
    // a kit says itself whether it runs (res.runs): a place that crashes is replaced, the rest of the kit is good (#197)
    if (c && !res.soft && (res.runs ?? !cannotRun(res.errors))) { const lost = res.unusable ? res.unusable.filter(u => u.used).length : drawsNothing(res.errors) ? 1 : 0; if (!lastRunnable || lost < lastRunnable.lost || (lost === lastRunnable.lost && res.errors.length <= lastRunnable.errors.length)) lastRunnable = { code: c, errors: res.errors, a, lost }; } // the fewest errors ships, the later of equals
    messages.push({ role: 'assistant', content: text || '(empty)' }, { role: 'user', content: `The validator rejected it:\n- ${res.errors.join('\n- ')}\nReturn the complete corrected code.` });
  }
  if (!code && soft) { code = soft.code; res = soft.res; }
  const errs = es => es.slice(0, 2).join('; ').replace(/\s+/g, ' ').slice(0, 200), bySimple = async () => { const r = !code && simple ? await simple(errs((lastRunnable || res).errors), lastRunnable) : null; return r && { code: r.code, preview: r.preview || null, crafted: false, simple: true }; };
  const ships = () => log(`${label}: shipping try ${lastRunnable.a} of ${tries}, the runnable one with the fewest errors (${lastRunnable.errors.length})`);
  if (!code && !prevCode) { const r = await bySimple(); if (r) return r; }
  if (!code && !prevCode && lastRunnable) { ships(); log(`${label}: no attempt passed every check; using the best one that runs (it failed: ${lastRunnable.errors.slice(0, 2).join('; ').slice(0, 200)})`); }
  if (!code && prevCode) { // a redraw that never passed is never silent (27 of 164 redraws kept the old code unannounced, findings §P)
    // the old code is checked against the step as it is now (its lines may have changed): kept while it still passes (the note is
    // not applied: a rejection the review reads), else it ships failing in the line the shipped_failing gate counts, replaced by the
    // last attempt that runs if there is one
    const bad = bannedIn(prevCode), old = bad ? { ok: false, errors: [`uses the forbidden browser global "${bad}" in code`] } : await validate(prevCode);
    const tried = errs((lastRunnable || res).errors), passes = old.ok || old.soft;
    if (must || !passes) { const r = await bySimple(); if (r) return r; }
    if (passes) { log(`${label} rejected: no redraw passed every check (${tried}), so the note is not applied; the previous code still passes and is kept`); return { code: prevCode, preview: null, crafted: false }; }
    if (lastRunnable) ships();
    log(`${label}: no attempt passed every check; using the best one that runs (it failed: ${lastRunnable ? `${tried}; the previous code fails too: ${errs(old.errors)}` : `the previous code is kept and fails now: ${errs(old.errors)}`})`);
    return { code: lastRunnable ? lastRunnable.code : prevCode, preview: null, crafted: false, errors: (lastRunnable || res).errors };
  }
  if (!code) return { code: lastRunnable?.code || null, preview: null, crafted: false, errors: (lastRunnable || res).errors };
  if (craftAsk && res.preview && !label.endsWith('-rev')) { // craft pass: the model looks at its own render and improves it (not on director revisions: the director's notes are that review)
    messages.push({ role: 'user', content: [{ type: 'text', text: craftAsk }, img(res.preview), { type: 'text', text: 'If it already meets the craft guide fully, reply with just KEEP. Otherwise return the complete improved code.' }] });
    const text = await m3(`${label}-craft`, system, messages);
    if (!/^\s*KEEP\s*$/i.test(text.replace(/```[a-z]*|```/g, '').trim()) && /function\s/.test(text)) {
      const check = async c => { const bad = bannedIn(c); return bad ? { ok: false, errors: [`uses the forbidden browser global "${bad}" in code (comments and strings are fine)`] } : validate(c); };
      let c = extractCode(text), r2 = await check(c);
      if (!r2.ok) { // one repair try, so a good improvement is not thrown away over one slip
        log(`${label} craft pass rejected (${r2.errors[0]}), one repair try`);
        messages.push({ role: 'assistant', content: text }, { role: 'user', content: `The validator rejected your improved version:\n- ${r2.errors.join('\n- ')}\nKeep the improvements, fix only this, and return the complete corrected code.` });
        const t2 = await m3(`${label}-craftfix`, system, messages);
        if (/function\s/.test(t2)) { c = extractCode(t2); r2 = await check(c); }
      }
      log(`${label} craft pass: ${r2.ok ? 'improved' : 'improvement rejected (' + r2.errors[0] + '), keeping first version'}`);
      if (!r2.ok) ckSave(`rejected_${label.replace(/[^w-]+/g, '_')}.js`, c); // kept for diagnosing validator rejections
      if (r2.ok) return { code: c, preview: r2.preview, crafted: true };
    } else log(`${label} craft pass: KEEP`);
  }
  return { code, preview: res.preview, crafted: false };
}
  return make;
}
