// The result builder shared by the page and the printable report: one call gives the active plan, the scenarios,
// the title experiment for every job and the comparison for the selected job and alternative.
(function (root) {
  const H = typeof HMT !== 'undefined' ? HMT : require('./decide.js');
  const settings = typeof HMTS !== 'undefined' ? HMTS : require('./settings.js');
  // Start with Personal Banker as New Accounts Clerks, before testing an advisor role.
  const opening = { job: 'J003', alt: '43-4141.00' };
  const ids = (r) => new Set(r.plan.move.concat(r.plan.train).map(x => x.employee_id));
  const money = (n) => '$' + Math.round(Math.abs(n)).toLocaleString('en-US');
  const signed = (n, f) => n === 0 ? '0' : (n > 0 ? '+' : '\u2212') + f(Math.abs(n));
  let cache = { key: null, val: null };

  // Which employee refills which vacated job: employee id -> destination job id.
  const placements = (r) => { const m = new Map(); for (const b of r.backfill) for (const id of b.ids) m.set(id, b.job_id); return m; };
  // People who are refilling a seat in both runs but in a different job. Returns { n, pairs: [{from, to, n}] } with job ids.
  function redirected(b, a) {
    const pb = placements(b), pa = placements(a), pairs = new Map(); let n = 0;
    for (const [id, to] of pa) if (pb.has(id) && pb.get(id) !== to) { n++; const k = pb.get(id) + '>' + to; pairs.set(k, (pairs.get(k) || 0) + 1); }
    return { n, pairs: [...pairs].map(([k, c]) => ({ from: k.split('>')[0], to: k.split('>')[1], n: c })).sort((x, y) => y.n - x.n || (x.from + x.to < y.from + y.to ? -1 : 1)) };
  }
  const sig = (r) => [r.answer.move, r.answer.train, r.answer.hire, r.answer.shortfall, r.cost.total, r.cost.total_with_backfill, r.backfill_summary.unfilled, r.backfill_summary.allocated, r.time.course_hours_total].join('|');

  function impactRows(data, S, base, baseIds) {
    return data.link_impact.map(li => {
      const alts = li.alternatives.map(a => {
        const r = H.decide(data, S, { [li.job_id]: a.code }); const s = ids(r);
        let enter = 0, leave = 0; s.forEach(i => { if (!baseIds.has(i)) enter++; }); baseIds.forEach(i => { if (!s.has(i)) leave++; });
        const re = redirected(base, r).n, dTotal = r.cost.total_with_backfill - base.cost.total_with_backfill, costOnly = enter + leave === 0 && (dTotal !== 0 || sig(r) !== sig(base));
        // effect: anything at all differs. shortlist: the list of names differs. costOnly: names stay, numbers move. redirectOnly: names and numbers stay, replacements go elsewhere.
        return { code: a.code, title: a.title, entering: enter, leaving: leave, moved: enter + leave, answer: r.answer, dTotal, redirected: re, costOnly, redirectOnly: enter + leave === 0 && !costOnly && re > 0,
          effect: enter + leave > 0 || sig(r) !== sig(base) || re > 0 };
      });
      alts.sort((x, y) => y.moved - x.moved || Math.abs(y.dTotal) - Math.abs(x.dTotal) || y.redirected - x.redirected || (x.title < y.title ? -1 : 1));
      return { job_id: li.job_id, title: li.title, headcount: li.headcount, chosen_code: li.chosen_code, chosen_title: li.chosen_title, alts,
        max: alts.reduce((m, a) => Math.max(m, a.moved), 0), maxTotal: alts.reduce((m, a) => Math.max(m, Math.abs(a.dTotal)), 0),
        anyEffect: alts.some(a => a.effect), costOnly: alts.every(a => a.moved === 0) && alts.some(a => a.effect) };
    }).sort((a, b) => b.max - a.max || b.maxTotal - a.maxTotal || (a.title < b.title ? -1 : 1));
  }
  // One sentence about the whole experiment, shared by the page, the report and the "cannot tell" list.
  function impactText(rows) {
    const top = rows[0];
    if (!top || (top.max === 0 && !top.anyEffect)) return 'At these settings no alternative reading of any job title changes the shortlist, the cost or the replacements.';
    const noList = rows.filter(x => x.max === 0), noEffect = rows.filter(x => !x.anyEffect).length;
    if (top.max === 0) return `At these settings no alternative reading changes who is shortlisted, but ${rows.length - noEffect} of ${rows.length} jobs still change cost or replacements under some reading.`;
    return `At these settings another reading of \u2018${top.title}\u2019 changes the shortlist by up to ${top.max} people. ${noList.length} of ${rows.length} jobs have no shortlist changes under any alternative reading${noList.length && noList.some(x => x.anyEffect) ? `, and ${noList.filter(x => x.anyEffect).length} of those still move cost or replacements` : ''}.`;
  }
  const NO_SHORTLIST = 'Nobody is on the shortlist at these settings (for example a 0% release cap) and no reading of a job title adds anyone, so there is nothing to compare. Raise the cap or press "Back to the bank\'s figures" to run the experiment.';

  // Sentences are built from raw numbers, never from formatted ones, and each clause is only said when it is true.
  function compare(data, S, row, altCode, base, baseIds) {
    const alt = row.alts.find(a => a.code === altCode); const r2 = H.decide(data, S, { [row.job_id]: altCode }); const s2 = ids(r2);
    const stay = [...baseIds].filter(i => s2.has(i)).length, leaving = [...baseIds].filter(i => !s2.has(i)), joining = [...s2].filter(i => !baseIds.has(i));
    const b = base, a = r2;
    const m = (label, x, y, f, key) => ({ label, key, reviewed: f(x), alternative: f(y), change: x === y ? '0' : signed(y - x, f), changed: x !== y, raw: [x, y] });
    const num = (n) => String(n), usd = (n) => '$' + Math.round(n).toLocaleString('en-US');
    const metrics = [
      m('Advisor seats still open', b.answer.shortfall, a.answer.shortfall, num, 'open'),
      m('Direct cost', b.cost.total, a.cost.total, usd, 'direct'),
      m('First-round vacancies after internal matching', b.backfill_summary.unfilled, a.backfill_summary.unfilled, num, 'vacancies'),
      m('Direct plus first-round estimate', b.cost.total_with_backfill, a.cost.total_with_backfill, usd, 'total'),
      m('Move now / train / hire', b.answer.move * 1e6 + b.answer.train * 1e3 + b.answer.hire, a.answer.move * 1e6 + a.answer.train * 1e3 + a.answer.hire, () => '', 'mix'),
      m('Course hours', b.time.course_hours_total, a.time.course_hours_total, num, 'hours'),
      m('Vacated seats refilled internally', b.backfill_summary.allocated, a.backfill_summary.allocated, num, 'refilled'),
    ];
    // the mix row prints counts rather than a difference
    metrics[4].reviewed = `${b.answer.move} / ${b.answer.train} / ${b.answer.hire}`; metrics[4].alternative = `${a.answer.move} / ${a.answer.train} / ${a.answer.hire}`;
    metrics[4].change = metrics[4].changed ? 'changes' : '0';
    const dOpen = a.answer.shortfall - b.answer.shortfall, dDirect = a.cost.total - b.cost.total, dVac = a.backfill_summary.unfilled - b.backfill_summary.unfilled, dTotal = a.cost.total_with_backfill - b.cost.total_with_backfill, dHours = a.time.course_hours_total - b.time.course_hours_total;
    const re = redirected(b, a), jt = (id) => data.jobs[id] ? data.jobs[id].title : id;
    const sameList = leaving.length === 0 && joining.length === 0, costChanged = metrics.some(x => x.changed), nothing = sameList && !costChanged && re.n === 0;
    const reText = re.n ? (re.pairs.length === 1 ? `${re.n} replacement${re.n === 1 ? '' : 's'} switch${re.n === 1 ? 'es' : ''} from ${jt(re.pairs[0].from)} to ${jt(re.pairs[0].to)}.` : `${re.n} replacements switch seats, mostly ${re.pairs[0].n} from ${jt(re.pairs[0].from)} to ${jt(re.pairs[0].to)}.`) : '';
    const sizeB = baseIds.size, sizeA = s2.size;
    const lead = sameList ? `${sizeB} shortlisted both times \u00b7 same people${nothing ? '' : costChanged ? ' \u00b7 cost and seats change' : ' \u00b7 replacements redirected'}`
      : sizeB === sizeA ? `${sizeB} shortlisted both times \u00b7 ${leaving.length} out \u00b7 ${joining.length} in` : `${sizeB} shortlisted before, ${sizeA} after \u00b7 ${leaving.length} out \u00b7 ${joining.length} in`;
    let sentence;
    if (nothing) sentence = 'No shortlist changes. The cost, the open seats and the replacements are identical under this reading.';
    else if (sameList && !costChanged) sentence = `The shortlist and cost stay the same. ${reText}`;
    else {
      const gap = dOpen === 0 ? `The advisor gap stays at ${b.answer.shortfall}.` : `The advisor gap moves from ${b.answer.shortfall} to ${a.answer.shortfall}.`;
      const direct = dDirect < 0 ? `Direct costs fall by ${money(dDirect)}` : dDirect > 0 ? `Direct costs rise by ${money(dDirect)}` : 'Direct costs stay the same';
      const vac = dVac > 0 ? `${dVac} more position${dVac === 1 ? '' : 's'} need${dVac === 1 ? 's' : ''} filling` : dVac < 0 ? `${-dVac} fewer position${dVac === -1 ? '' : 's'} need${dVac === -1 ? 's' : ''} filling` : 'the same number of positions need filling';
      const joiner = (dDirect < 0 && dVac > 0) || (dDirect > 0 && dVac < 0) ? ', but ' : ', and ';
      const tot = dTotal === 0 ? 'Including first-round replacements, the estimated cost does not change.' : `Including first-round replacements, the estimated cost ${dTotal > 0 ? 'rises' : 'falls'} by ${money(dTotal)}.`;
      const people = sameList ? 'No shortlist changes. ' : '';
      // Replacement switches are evidence (see redirected), said in the sentence only when they are the primary finding above.
      sentence = `${people}${gap} ${direct}${joiner}${vac}. ${tot}`;
    }
    return { job_id: row.job_id, alt, alt_code: altCode, row, r2, stay, leaving, joining, metrics, lead, sentence, sameList, nothing, redirected: re };
  }

  function build(data, S, sel) {
    sel = sel || {};
    const key = JSON.stringify([S, sel.job || null, sel.alt || null]);
    if (cache.key === key) return cache.val;
    const r = H.decide(data, S), baseIds = ids(r);
    const scenarios = H.scenarios(data, S);
    const rows = impactRows(data, S, r, baseIds);
    const impact = { base: r, baseIds, rows };
    // Only the opening example changes. Explicit selections and impact rankings take precedence.
    const useOpening = !sel.job && !sel.alt && settings.isDefault(data, { ...settings.defaults(data), ...S });
    const choice = useOpening ? opening : sel;
    const row = rows.find(x => x.job_id === choice.job) || rows[0];
    const altCode = row.alts.find(a => a.code === choice.alt)?.code ?? row.alts[0]?.code ?? null;
    // The comparison is shown whenever the reviewed list has people or any alternative reading has any effect.
    const visible = baseIds.size > 0 || rows.some(x => x.anyEffect);
    const cmp = altCode && visible ? compare(data, S, row, altCode, r, baseIds) : null;
    const val = { r, scenarios, impact, rows, visible, selected: { job: row.job_id, alt: altCode }, compare: cmp };
    cache = { key, val };
    return val;
  }
  // True when the page's settings and selected comparison are exactly what the sample PDF shows.
  let defSel = null;
  function isSample(data, S, job, alt) {
    if (!settings.isDefault(data, S)) return false;
    if (!job) return true;
    if (!defSel) { const keep = cache; defSel = build(data, S, {}).selected; cache = keep; }
    return job === defSel.job && (alt || defSel.alt) === defSel.alt;
  }
  root.HMTV = { build, compare, ids, money, impactText, isSample, NO_SHORTLIST };
  if (typeof module !== 'undefined') module.exports = root.HMTV;
})(typeof window !== 'undefined' ? window : globalThis);
