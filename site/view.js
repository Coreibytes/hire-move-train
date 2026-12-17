// The result builder shared by the page and the printable report: one call gives the active plan, the scenarios,
// the title experiment for every job and the comparison for the selected job and alternative.
(function (root) {
  const H = typeof HMT !== 'undefined' ? HMT : require('./decide.js');
  const ids = (r) => new Set(r.plan.move.concat(r.plan.train).map(x => x.employee_id));
  const money = (n) => '$' + Math.round(Math.abs(n)).toLocaleString('en-US');
  const signed = (n, f) => n === 0 ? '0' : (n > 0 ? '+' : '\u2212') + f(Math.abs(n));
  let cache = { key: null, val: null };

  function impactRows(data, S, base, baseIds) {
    return data.link_impact.map(li => {
      const alts = li.alternatives.map(a => {
        const r = H.decide(data, S, { [li.job_id]: a.code }); const s = ids(r);
        let enter = 0, leave = 0; s.forEach(i => { if (!baseIds.has(i)) enter++; }); baseIds.forEach(i => { if (!s.has(i)) leave++; });
        return { code: a.code, title: a.title, entering: enter, leaving: leave, moved: enter + leave, answer: r.answer, dTotal: r.cost.total_with_backfill - base.cost.total_with_backfill };
      });
      alts.sort((x, y) => y.moved - x.moved || Math.abs(y.dTotal) - Math.abs(x.dTotal) || (x.title < y.title ? -1 : 1));
      return { job_id: li.job_id, title: li.title, headcount: li.headcount, chosen_code: li.chosen_code, chosen_title: li.chosen_title, alts,
        max: alts.reduce((m, a) => Math.max(m, a.moved), 0), maxTotal: alts.reduce((m, a) => Math.max(m, Math.abs(a.dTotal)), 0) };
    }).sort((a, b) => b.max - a.max || b.maxTotal - a.maxTotal || (a.title < b.title ? -1 : 1));
  }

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
    const sameList = leaving.length === 0 && joining.length === 0, nothing = sameList && !metrics.some(x => x.changed);
    const sizeB = baseIds.size, sizeA = s2.size;
    const lead = nothing ? `${sizeB} shortlisted both times \u00b7 same people \u00b7 nothing else changes`
      : sizeB === sizeA ? `${sizeB} shortlisted both times \u00b7 ${leaving.length} out \u00b7 ${joining.length} in` : `${sizeB} shortlisted before, ${sizeA} after \u00b7 ${leaving.length} out \u00b7 ${joining.length} in`;
    let sentence;
    if (nothing) sentence = 'Nothing changes: the same people are shortlisted and the cost, the open seats and the replacements are identical. This title is not worth more review time.';
    else {
      const gap = dOpen === 0 ? `The advisor gap stays at ${b.answer.shortfall}.` : `The advisor gap moves from ${b.answer.shortfall} to ${a.answer.shortfall}.`;
      const direct = dDirect < 0 ? `cuts direct spending by ${money(dDirect)}` : dDirect > 0 ? `raises direct spending by ${money(dDirect)}` : 'leaves direct spending unchanged';
      const vac = dVac > 0 ? `leaves ${dVac} more seat${dVac === 1 ? '' : 's'} to refill` : dVac < 0 ? `leaves ${-dVac} fewer seat${dVac === -1 ? '' : 's'} to refill` : 'leaves the same number of seats to refill';
      const joiner = (dDirect < 0 && dVac > 0) || (dDirect > 0 && dVac < 0) ? ' but ' : ' and ';
      const tot = dTotal === 0 ? 'Including first-round replacements, the estimate does not change.' : `Including first-round replacements, the estimate ${dTotal > 0 ? 'rises' : 'falls'} by ${money(dTotal)}.`;
      const people = sameList ? 'The shortlist is the same people. ' : '';
      const hours = dHours !== 0 ? ` Course hours ${dHours > 0 ? 'rise' : 'fall'} from ${b.time.course_hours_total} to ${a.time.course_hours_total}.` : '';
      sentence = `${people}${gap} This reading ${direct}${joiner}${vac}. ${tot}${hours}`;
    }
    return { job_id: row.job_id, alt, alt_code: altCode, row, r2, stay, leaving, joining, metrics, lead, sentence, sameList, nothing };
  }

  function build(data, S, sel) {
    sel = sel || {};
    const key = JSON.stringify([S, sel.job || null, sel.alt || null]);
    if (cache.key === key) return cache.val;
    const r = H.decide(data, S), baseIds = ids(r);
    const scenarios = H.scenarios(data, S);
    const rows = impactRows(data, S, r, baseIds);
    const impact = { base: r, baseIds, rows };
    let row = rows.find(x => x.job_id === sel.job) || rows[0];
    let altCode = sel.alt && row.alts.some(a => a.code === sel.alt) ? sel.alt : (row.alts[0] ? row.alts[0].code : null);
    const cmp = altCode && r.plan.move.length + r.plan.train.length > 0 ? compare(data, S, row, altCode, r, baseIds) : null;
    const val = { r, scenarios, impact, rows, selected: { job: row.job_id, alt: altCode }, compare: cmp };
    cache = { key, val };
    return val;
  }
  root.HMTV = { build, compare, ids, money };
  if (typeof module !== 'undefined') module.exports = root.HMTV;
})(typeof window !== 'undefined' ? window : globalThis);
