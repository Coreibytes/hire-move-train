// One strict parser and serializer for the 11 settings, the selected job and the alternative reading.
// The page, the printable report and the PDF generator all use it, so a report URL reproduces the screen.
(function (root) {
  const KEYS = ['seats', 'months', 'cost_external_hire_usd', 'cost_training_per_person_usd', 'cost_backfill_per_seat_usd', 'licence_study_weeks', 'study_hours_per_week', 'hires_per_month', 'near_depth', 'ready_min', 'release_cap_pct'];
  const NAMES = { seats: 'seats', months: 'months', cost_external_hire_usd: 'cost of an outside hire', cost_training_per_person_usd: 'cost of training one person', cost_backfill_per_seat_usd: 'backfill allowance', licence_study_weeks: 'licence study weeks', near_depth: 'near depth', ready_min: 'ready threshold', release_cap_pct: 'release cap', study_hours_per_week: 'study hours a week', hires_per_month: 'hires a month' };
  const INTEGER = ['seats', 'months', 'near_depth', 'ready_min'];
  const NUMBER_RE = /^[+-]?(\d+(\.\d*)?|\.\d+)$/;

  const defaults = (data) => { const s = {}; for (const k of KEYS) s[k] = data.settings[k]; s.hires_per_month = data.pace.hires_per_month; return s; };
  const bound = (data, k) => { const b = HMT.BOUNDS[k]; return [b[0], k === 'ready_min' ? data.target.dwas.length : b[1]]; };

  // Strict: the whole text must be a finite number; "3abc", "", "NaN", "1e999" are refused, not partly read.
  function parseNumber(text) {
    const t = String(text).trim();
    if (!NUMBER_RE.test(t)) return NaN;
    const v = Number(t);
    return Number.isFinite(v) ? v : NaN;
  }
  function fieldError(data, k, v) {
    if (typeof v !== 'number' || !Number.isFinite(v)) return `${NAMES[k]}: enter a number`;
    const [lo, hi] = bound(data, k);
    if (v < lo || v > hi) return `${NAMES[k]}: must be between ${lo} and ${hi}`;
    if (INTEGER.includes(k) && v !== Math.floor(v)) return `${NAMES[k]}: whole number`;
    return null;
  }
  function validate(data, S) { return KEYS.map(k => fieldError(data, k, S[k])).filter(Boolean); }

  // Reads ?seats=..&job=..&alt=..; returns { settings, job, alt, errors }. Unknown or malformed values are errors, never silently dropped.
  function parseQuery(data, search) {
    const qs = new URLSearchParams(search), S = defaults(data), errors = [];
    for (const k of KEYS) if (qs.has(k)) { const v = parseNumber(qs.get(k)); const e = fieldError(data, k, v); if (e) errors.push(e); else S[k] = v; }
    let job = null, alt = null;
    if (qs.has('job') || qs.has('alt')) {
      job = qs.get('job'); alt = qs.get('alt');
      const li = data.link_impact.find(x => x.job_id === job);
      if (!li) errors.push(`job: ${job} is not a job in this bank`);
      else if (alt !== null && !li.alternatives.some(a => a.code === alt)) errors.push(`alt: ${alt} is not an alternative reading of ${li.title}`);
    }
    // A query with any refused value is refused as a unit: the page shows the bank's figures, never a mix of the good and the bad.
    if (errors.length) return { settings: defaults(data), job: null, alt: null, errors };
    return { settings: S, job, alt, errors };
  }
  function toQuery(data, S, job, alt) {
    const p = new URLSearchParams(); for (const k of KEYS) p.set(k, String(S[k]));
    if (job) p.set('job', job); if (job && alt) p.set('alt', alt);
    return p.toString();
  }
  const isDefault = (data, S) => { const d = defaults(data); return KEYS.every(k => S[k] === d[k]); };

  root.HMTS = { KEYS, NAMES, INTEGER, defaults, bound, parseNumber, fieldError, validate, parseQuery, toQuery, isDefault };
  if (typeof module !== 'undefined') module.exports = root.HMTS;
})(typeof window !== 'undefined' ? window : globalThis);
