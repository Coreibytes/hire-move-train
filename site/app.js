// Renders the answer page from data.json. All numbers come from HMT.decide through HMTV.build; settings parsing is HMTS.
// No framework, no build step. Draft input text is kept apart from the last valid settings (S).
(async function () {
  const $ = (id) => document.getElementById(id);
  const { esc, fmt, usd, usdc, seatBar } = HMTC;
  let data;
  try { data = await (await fetch('data.json')).json(); } catch (e) { $('hero').innerHTML = '<div class="block"><b>The data file did not load.</b> Reload the page; if it keeps failing, the build is incomplete.</div>'; return; }
  const KEYS = HMTS.KEYS, NAMES = HMTS.NAMES;
  const nDwas = data.target.dwas.length;
  const parsed = HMTS.parseQuery(data, location.search);
  const S = Object.assign({}, parsed.settings);
  const state = { source: 'clean', job: parsed.job, alt: parsed.alt, pending: false, invalid: false };
  const draft = {};
  // The findings of whichever delivery is active, or null when it passed. The received delivery failing blocks everything, on load and after reset.
  const activeFindings = () => state.source === 'broken' ? data.door_check.broken.findings : (data.door_check.good.passed ? null : data.door_check.good.findings);
  let view = null;
  const liveImpact = () => view.impact;

  const clean = (t) => String(t).replace(/\s+/g, ' ');
  $('footer').innerHTML = `${esc(data.label)} Built by <a href="https://www.linkedin.com/in/habibferdous" target="_blank" rel="noopener">Habib Ferdous</a>. O*NET data: ${esc(data.sources.onet)}, used under the <a href="https://www.onetcenter.org/license_db.html">CC BY 4.0 license</a>; O*NET® is a trademark of the U.S. Department of Labor, Employment and Training Administration. JobBERT-v2 is TechWolf's open model (MIT). BLS figures: Occupational Outlook Handbook, retrieved 2026-12-14. Every number on this page comes from the run in <span class="mono">decide.js</span>, which mirrors <span class="mono">hmt/decision.py</span>; a test checks they agree, and a second test re-derives the answer from the raw files. This page counts visits (country, referrer, browser; no cookies, no personal data) with <a href="https://www.goatcounter.com/">GoatCounter</a>.`;
  // A link with any refused value is refused as a unit: the bank's figures show, with this warning, until the person edits or resets.
  let linkWarning = parsed.errors.length ? `<strong>This link had settings the model refuses, so none of its settings were used and the bank's figures are showing.</strong> ${parsed.errors.map(esc).join('; ')}.` : '';

  // ---------- assumptions (draft text stays separate from the last valid settings) ----------
  const FIELDS = [
    ['The question', [['seats', 'Seats to fill', 1, ''], ['months', 'Months to the deadline', 1, '']]],
    ["The bank's numbers", [['cost_external_hire_usd', 'Cost of one outside hire ($)', 1000, ''], ['cost_training_per_person_usd', 'Cost of training one person ($)', 500, ''], ['cost_backfill_per_seat_usd', 'Backfill allowance per refilled seat ($)', 500, 'optional, shown separately'],
      ['licence_study_weeks', 'Licence study (weeks)', 1, 'Series 7 and 66'], ['study_hours_per_week', 'Study hours a week', 0.5, ''], ['hires_per_month', 'Hires a month', 0.01, `the bank's past pace is ${data.pace.hires_per_month}`]]],
    ["The HR lead's judgment", [['near_depth', 'Near: within the closest N related jobs (of 20)', 1, "O*NET's related list"], ['ready_min', `Ready: activities already shown (of ${nDwas})`, 1, ''], ['release_cap_pct', 'Release cap: % of a job that can leave', 5, 'applies to every job']]],
  ];
  const stepAttr = (k) => HMTS.INTEGER.includes(k) ? 'step="1"' : 'step="any"';
  $('fields').innerHTML = FIELDS.map(([g, fs]) => `<div class="fgroup">${esc(g)}</div>` + fs.map(([k, label, , hint]) => { const [lo, hi] = HMTS.bound(data, k); return `<div class="field"><label for="f_${k}">${esc(label)}</label><input id="f_${k}" type="text" inputmode="decimal" autocomplete="off" ${stepAttr(k)} data-k="${k}" value="${S[k]}" aria-describedby="h_${k}"><div class="hint" id="h_${k}">${esc(hint)}${hint ? ' \u00b7 ' : ''}${lo} to ${hi}</div></div>`; }).join('')).join('');
  function inputs() { return [...document.querySelectorAll('#fields input')]; }
  function syncInputs() { for (const i of inputs()) { i.value = S[i.dataset.k]; i.classList.remove('bad'); i.removeAttribute('aria-invalid'); delete draft[i.dataset.k]; } }
  // Validates every draft together; commits only when all are valid, so a half-typed number never changes the page.
  function commitDrafts(changedKey) {
    const next = Object.assign({}, S), errs = [];
    for (const i of inputs()) {
      const k = i.dataset.k, txt = k in draft ? draft[k] : String(S[k]);
      const v = HMTS.parseNumber(txt), e = HMTS.fieldError(data, k, v);
      i.classList.toggle('bad', !!e); if (e) { i.setAttribute('aria-invalid', 'true'); errs.push(e); } else { i.removeAttribute('aria-invalid'); next[k] = v; }
    }
    $('errors').innerHTML = errs.length ? `<strong>The page is keeping the last valid answer.</strong> ${errs.map(esc).join('; ')}.` : linkWarning;
    $('errors').style.display = errs.length || linkWarning ? 'block' : 'none';
    if (linkWarning && !errs.length) $('assump').open = true;
    state.invalid = errs.length > 0;
    if (errs.length) { $('assump').open = true; invalidate(); return false; }
    Object.assign(S, next);
    return true;
  }
  $('fields').addEventListener('input', (e) => { const k = e.target.dataset.k; if (!k) return; draft[k] = e.target.value; if (commitDrafts(k)) { linkWarning = ''; $('errors').style.display = 'none'; for (const key of KEYS) delete draft[key]; render(); } });
  $('reset-btn').onclick = () => { Object.assign(S, HMTS.defaults(data)); state.job = null; state.alt = null; state.source = 'clean'; state.invalid = false; linkWarning = ''; syncInputs(); $('errors').style.display = 'none'; render(); };

  // ---------- exports ----------
  function exportState() {
    const sample = $('sample-pdf'); const live = $('print-live');
    const blocked = activeFindings() !== null, off = blocked || state.pending || state.invalid;
    sample.hidden = false; // the sample PDF is a fixed file and does not depend on the page state
    live.setAttribute('aria-disabled', off ? 'true' : 'false'); live.classList.toggle('disabled', off);
    live.tabIndex = off ? -1 : 0;
    live.href = off ? '#' : 'report.html?' + HMTS.toQuery(data, S, state.job, state.alt);
    const sameAsSample = !off && HMTV.isSample(data, S, state.job, state.alt);
    $('print-note').textContent = blocked ? 'Current-plan output is off while the delivery is rejected.' : state.invalid ? 'Fix the highlighted assumption to print the current plan.' : state.pending ? 'Updating\u2026' : (sameAsSample ? 'Same numbers as the sample PDF.' : 'Prints the settings and title comparison you see now; the sample PDF always shows the bank\'s figures and its default comparison.');
  }
  $('print-live').addEventListener('click', (e) => { if (e.currentTarget.getAttribute('aria-disabled') === 'true') e.preventDefault(); });

  // ---------- hero ----------
  function renderHero(r) {
    const a = r.answer, seats = S.seats, dn = r.do_nothing, bs = r.backfill_summary, c = r.cost;
    const covered = seats - a.shortfall, people = a.move + a.train;
    const changed = !HMTS.isDefault(data, S);
    const jobsLose = bs.jobs;
    $('hero').innerHTML = `${changed ? '<div class="changed" role="status">These are changed settings, not the bank\'s figures. <button class="secondary" id="back-default">Back to the bank\'s figures</button></div>' : ''}
      <div class="need">${esc(data.bank.replace(' (invented)', ''))} needs <b>${seats}</b> more ${esc(data.target.title)}s in <b>${S.months}</b> months.</div>
      <div class="covered"><span class="big">${covered} of ${seats}</span> advisor seats covered \u00b7 <span class="open">${a.shortfall} open</span></div>
      <div class="actions"><a class="btn" href="#lab-section">Test a job title</a> <a class="btn secondary" href="#compare-section">See the three options</a></div>
      <h2 class="answer">${esc(r.sentence)}.</h2>
      <div class="rowlabel">The plan</div>
      ${seatBar({ move: a.move, train: a.train, hire: a.hire, empty: a.shortfall }, seats)}
      <div class="rowlabel">If nothing changes (the bank's past hiring pace of ${dn.pace_history} a month)</div>
      ${seatBar({ hire: Math.min(seats, dn.hires_at_past_pace), empty: dn.gap }, seats, { small: true })}
      ${dn.pace_assumed ? `<div class="small assumed" style="margin-top:6px">Capacity for ${dn.hires_by_deadline} hires over ${S.months} months (an assumed ${dn.pace_per_month} a month). This plan needs ${a.hire}.</div>` : ''}
      <div class="kpis">
        <div class="kpi"><div class="label">Direct cost</div><div class="big">${usdc(c.total)}</div><div class="sub">for ${c.filled_seats} filled seats (${usd(c.per_filled_seat)} each). Hiring those ${c.filled_seats} outside: ${usdc(c.same_outcome_all_hire)}.</div></div>
        <div class="kpi"><div class="label">Time</div><div class="big">${r.time.longest_training_weeks} wk</div><div class="sub">longest training path; the deadline is ${r.time.weeks_available} weeks away.</div></div>
        <div class="kpi"><div class="label">Left behind</div><div class="big">${bs.vacated} seats</div><div class="sub">${bs.vacated ? `${bs.allocated} refilled from nearby jobs, ${bs.unfilled} stay empty. Direct plus first-round estimate: ${usdc(c.total_with_backfill)}.` : 'Nobody moves, so no seat is vacated.'}</div></div>
        <div class="kpi"><div class="label">People decide</div><div class="big">${people}</div><div class="sub">${people ? `each must want the move; ${jobsLose} job types lose people.` : 'nobody is on a list under these settings.'}</div></div>
      </div>
`;
  }
  $('hero').addEventListener('click', (e) => { if (e.target.id === 'back-default') $('reset-btn').click(); });

  // ---------- scenarios: one aligned comparison table ----------
  function renderScenarios(all) {
    const cur = all[0], sc = all.slice(1);
    const same = (x) => x.feasible && x.move === cur.move && x.train === cur.train && x.hire === cur.hire && x.release_cap_pct === cur.release_cap_pct && x.hires_per_month === cur.hires_per_month;
    const rows = sc.map((x, i) => {
      if (!x.feasible) return `<tr class="infeasible"><th scope="row" data-label="Plan">${esc(x.name)}<div class="why">${esc(x.why)}</div></th><td colspan="6" data-label="Result"><strong>Not feasible.</strong> It needs ${fmt(x.required_hires_per_month)} hires a month; the model allows ${fmt(x.allowed_max)}. About ${fmt(x.remaining_gap)} advisor seats would stay open even at the maximum.</td><td data-label="Action"><button class="secondary" disabled aria-label="Apply ${esc(x.name)} (not feasible)">Apply</button></td></tr>`;
      const act = same(x) ? '<span class="tag">showing now</span>' : `<button class="secondary try" data-cap="${x.release_cap_pct}" data-pace="${x.hires_per_month}" aria-label="Apply ${esc(x.name)}">Apply</button>`;
      return `<tr class="${same(x) ? 'current' : ''}"><th scope="row" data-label="Plan">${esc(x.name)}<div class="why">${esc(x.why)}</div></th>
        <td data-label="Release cap" class="num">${x.release_cap_pct}%${x.policy_exception ? '<div class="why exc">policy exception</div>' : ''}</td>
        <td data-label="Planned hires a month" class="num">${x.hires_per_month}${x.pace_assumed ? ' <span class="assumed">assumed</span>' : ''}</td>
        <td data-label="Move / train / hire" class="num">${x.move} / ${x.train} / ${x.hire}</td>
        <td data-label="Advisor gap" class="num">${x.shortfall}</td>
        <td data-label="First-round vacancies" class="num">${x.backfill_unfilled}</td>
        <td data-label="Direct spend / direct plus first-round" class="num">${usdc(x.cost_total)} / ${usdc(x.cost_with_backfill)}</td>
        <td data-label="Action">${act}</td></tr>`;
    }).join('');
    $('scenarios').innerHTML = `<div class="tw" tabindex="0" role="region" aria-label="Plan comparison"><table class="cmpt"><caption class="sr">Three alternative plans compared with the settings you see now</caption><thead><tr><th scope="col">Plan</th><th scope="col" class="num">Release cap</th><th scope="col" class="num">Planned hires a month</th><th scope="col" class="num">Move / train / hire</th><th scope="col" class="num">Advisor gap</th><th scope="col" class="num">First-round vacancies</th><th scope="col" class="num">Direct spend / direct plus first-round</th><th scope="col">Action</th></tr></thead><tbody>${rows}</tbody></table></div>
      <p class="small">Direct spend is training plus outside advisor hires. Direct plus first-round adds the first round of replacements for seats the plan empties: internal at the allowance, the rest hired outside. Those outside hires are priced without a recruiting timetable, and internal replacements empty their own jobs; the model stops after one round.</p>`;
  }
  $('scenarios').addEventListener('click', (e) => {
    const b = e.target.closest('button.try'); if (!b) return;
    S.release_cap_pct = parseFloat(b.dataset.cap); S.hires_per_month = parseFloat(b.dataset.pace);
    syncInputs(); state.invalid = false; linkWarning = ''; $('errors').style.display = 'none'; render();
    $('hero-section').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  // ---------- job title experiment ----------
  function renderLab() {
    const { rows, base } = view.impact, r = base;
    const cmp = view.compare;
    const top = rows.filter(x => x.max > 0).slice(0, 8), maxv = Math.max(1, top[0] ? top[0].max : 1), none = rows.filter(x => x.max === 0).length, noneCost = rows.filter(x => x.max === 0 && x.anyEffect).length;
    if (!view.visible || !cmp) { $('lab').innerHTML = `<p><strong>Nothing to compare.</strong> ${esc(HMTV.NO_SHORTLIST)}</p>`; return; }
    const row = view.rows.find(x => x.job_id === view.selected.job), altCode = view.selected.alt, sug = data.link_suggestions.find(s => s.job_id === row.job_id);
    const nextReading = HMTV.isSample(data, S, row.job_id, altCode)
      ? row.alts.find(a => a.code === '13-2052.00' && a.moved > cmp.alt.moved) : null;
    const hint = nextReading ? `Try “${esc(nextReading.title)}” to see ${nextReading.moved} shortlist changes.`
      : cmp.alt.moved ? `${cmp.alt.moved} shortlist changes`
      : cmp.alt.costOnly ? 'no shortlist changes, cost differs'
      : cmp.alt.redirectOnly ? 'no shortlist changes, replacements redirected'
      : cmp.alt.effect ? 'no shortlist changes, other effects' : 'no shortlist changes';
    const firstGuess = sug ? sug.jobbert_top[0] : null;
    const job = data.jobs[row.job_id];
    const metricRows = cmp.metrics.map(m => `<tr><th scope="row">${esc(m.label)}</th><td class="num">${esc(m.reviewed)}</td><td class="num${m.changed ? ' diff' : ''}">${esc(m.alternative)}</td><td class="num${m.changed ? ' diff' : ''}">${esc(m.change)}</td></tr>`).join('');
    const tbl = (ids, P, empty) => ids.length ? `<div class="tw" tabindex="0" role="region" aria-label="Employee list"><table><tr><th>ID</th><th>Current job</th><th class="num">Near</th><th class="num">Ready</th></tr>${ids.map(i => { const p = P.people.find(q => q.employee_id === i); return `<tr><td class="mono">${i}</td><td>${esc(data.jobs[p.job_id].title)}</td><td class="num">${p.near_index === null ? '\u2013' : p.near_index}</td><td class="num">${p.ready_exact} of ${nDwas}</td></tr>`; }).join('')}</table></div>` : `<div class="small">${empty}</div>`;
    const P0 = HMT.prepare(data), P1 = HMT.prepare(data, { [row.job_id]: altCode });
    const total = cmp.stay + cmp.leaving.length + cmp.joining.length || 1;
    const seg = (cls, n) => n ? `<div class="${cls}" style="flex:${n} 1 0"></div>` : '';
    const jd = job.description ? esc(job.description.length > 360 ? job.description.slice(0, 357) + '\u2026' : job.description) : '';
    const question = row.job_id === 'J003' ? 'Do personal bankers recommend investments themselves or refer customers to an advisor?' : `Does the description for ${esc(row.title)} read like ${esc(row.chosen_title)} or like ${esc(cmp.alt.title)}?`;
    $('lab').innerHTML = `
      <div class="controls">
        <div><label for="lab-job">Job title</label><select id="lab-job">${rows.map(x => `<option value="${x.job_id}"${x.job_id === row.job_id ? ' selected' : ''}>${esc(x.title)}${x.max === 0 && x.anyEffect ? ' \u00b7 cost only' : ''}</option>`).join('')}</select>
          <div class="small selhint" id="job-hint">${row.headcount} people \u00b7 ${row.max ? `up to ${row.max} shortlist changes` : row.anyEffect ? 'no shortlist changes, some cost or replacement effects' : 'no shortlist changes'}</div></div>
        <div><label for="lab-alt">Read it as</label><select id="lab-alt" aria-describedby="alt-hint">${row.alts.map((a, i) => `<option value="${a.code}"${a.code === altCode ? ' selected' : ''}>${esc(a.title)}${i === 0 && a.moved > 0 ? ' \u00b7 largest' : ''}</option>`).join('')}</select>
          <div class="small selhint" id="alt-hint">${hint}</div></div>
      </div>
      <div class="lead2" id="lab-lead">${esc(cmp.lead)}</div>
      <div class="shift" role="img" aria-label="${cmp.stay} stay, ${cmp.leaving.length} leave, ${cmp.joining.length} join">${seg('stay', cmp.stay)}${seg('leave', cmp.leaving.length)}${seg('join', cmp.joining.length)}</div>
      <div class="legend"><span><i class="sw hire"></i>Stay on the list ${cmp.stay}</span>${cmp.leaving.length ? `<span><i class="sw empty"></i>Drop off ${cmp.leaving.length}</span>` : ''}${cmp.joining.length ? `<span><i class="sw out"></i>Join ${cmp.joining.length}</span>` : ''}</div>
      <p class="readas"><span class="h">Reviewed reading</span> ${esc(row.chosen_title)} <span class="h">Alternative</span> ${esc(cmp.alt.title)}</p>
      <p class="verdict" id="lab-verdict">${esc(cmp.sentence)}</p>
      <div class="tw" tabindex="0" role="region" aria-label="Reviewed and alternative compared"><table class="cmp"><thead><tr><th scope="col">Metric</th><th scope="col" class="num">Reviewed</th><th scope="col" class="num">Alternative</th><th scope="col" class="num">Change</th></tr></thead><tbody>${metricRows}</tbody></table></div>
      <div class="review"><div class="h">Review question</div><p><strong>${question}</strong></p>${jd ? `<blockquote>${jd}</blockquote>` : ''}<p class="small">Reviewer's reason for the current link: ${esc(job.link_note)}${firstGuess ? ` The model's first suggestion for this title was ${esc(firstGuess.title)}; it scores titles only, a reviewer reads the description.` : ''}</p></div>
      <h3>Which titles matter most</h3>
      <div role="list">${top.map((x, i) => `<button type="button" role="listitem" class="hbar${x.job_id === row.job_id ? ' sel' : ''}" data-job="${x.job_id}" aria-pressed="${x.job_id === row.job_id}"><span>${esc(x.title)}${i === 0 ? ' <em>largest change</em>' : ''}</span><span class="track"><span class="fill" style="width:${x.max / maxv * 100}%"></span></span><span class="num">${x.max}</span></button>`).join('')}</div>
      <p class="small">${none} of ${rows.length} jobs have no shortlist changes under any alternative reading${noneCost ? `; ${noneCost} of those still change cost or replacements and are marked "cost only"` : ''}. The bars count shortlist changes under the worst alternative reading.</p>
      ${cmp.redirected.n && !(cmp.sameList && !cmp.metrics.some(x => x.changed)) ? `<details><summary>Replacement destinations that change (${cmp.redirected.n})</summary><div class="small">${cmp.redirected.pairs.map(x => `${x.n} from ${esc(data.jobs[x.from].title)} to ${esc(data.jobs[x.to].title)}`).join('; ')}.</div></details>` : ''}
      <details><summary>Who leaves (${cmp.leaving.length}) and who joins (${cmp.joining.length})</summary><h3>Drop off the list</h3>${tbl(cmp.leaving, P0, 'Nobody.')}<h3>Join the list</h3>${tbl(cmp.joining, P1, 'Nobody.')}</details>`;
  }
  function announce(msg) { const el = $('live'); el.textContent = ''; setTimeout(() => { el.textContent = msg; }, 30); }
  function labChange(focusId) {
    state.job = $('lab-job') ? state.job : state.job; render(focusId);
  }
  $('lab').addEventListener('change', (e) => {
    if (e.target.id === 'lab-job') { state.job = e.target.value; state.alt = null; render('lab-job'); }
    if (e.target.id === 'lab-alt') { state.alt = e.target.value; render('lab-alt'); }
  });
  $('lab').addEventListener('click', (e) => { const b = e.target.closest('.hbar'); if (b) { state.job = b.dataset.job; state.alt = null; render('bar:' + b.dataset.job); } });

  // ---------- data check ----------
  function findingCards(f) { return `<ol class="fcards">${f.map((x, i) => `<li class="fcard"${i === 0 ? ' id="first-finding" tabindex="-1"' : ''}><div><span class="k">File</span> <span class="mono">${esc(x.file)}</span></div><div><span class="k">Row</span> ${x.row === null ? 'whole file' : x.row}</div><div><span class="k">Rule</span> <span class="mono">${esc(x.rule)}</span></div><div class="bad"><span class="k">What is wrong</span> ${esc(x.message)}</div><div><span class="k">Corrective action</span> ${esc(x.action)}</div></li>`).join('')}</ol>`; }
  function renderCheck() {
    const dc = data.door_check, broken = state.source === 'broken', found = activeFindings();
    const toggle = `<div class="seg2" role="group" aria-label="Which delivery"><button data-src="clean" aria-pressed="${!broken}" class="${broken ? '' : 'on'}">${dc.good.passed ? 'Clean delivery' : 'Delivery as received'}</button><button data-src="broken" aria-pressed="${broken}" class="${broken ? 'on' : ''}">Delivery with ${dc.broken.findings.length} planted mistakes</button></div>`;
    let body;
    if (!found) {
      const files = Object.values(dc.good.files), rowsN = files.reduce((a, f) => a + f.rows, 0);
      body = `<div class="pass"><b>${dc.good.passed ? 'Passed.' : 'Failed.'}</b> ${files.length} files, ${fmt(rowsN)} rows, ${dc.good.findings.length} findings. ${dc.good.passed ? 'The run may start.' : 'The run is blocked.'}</div>
        <details><summary>The ${files.length} files checked</summary><div class="tw" tabindex="0" role="region" aria-label="Files checked"><table><tr><th>File</th><th class="num">Rows</th><th>Result</th></tr>${files.map(f => `<tr><td class="mono">${esc(f.file)}</td><td class="num">${f.rows}</td><td class="ok">passed</td></tr>`).join('')}</table></div></details>
        <p class="small">Assumptions where the specification is silent: ${dc.good.assumptions.map(esc).join(' ')}</p>`;
    } else {
      const f = found, nfiles = new Set(f.map(x => x.file)).size;
      body = `<div class="block" role="alert"><b>Rejected.</b> ${f.length} findings in ${nfiles} files. Nothing downstream ran: no shortlist, no cost, no scenarios. The answer is withheld until the delivery is fixed and resent.</div>
        <div class="tw wide" tabindex="0" role="region" aria-label="Findings"><table><tr><th>File</th><th class="num">Row</th><th>Rule</th><th>What is wrong</th><th>Corrective action</th></tr>${f.map(x => `<tr><td class="mono">${esc(x.file)}</td><td class="num">${x.row === null ? '\u2013' : x.row}</td><td class="mono">${esc(x.rule)}</td><td class="bad">${esc(x.message)}</td><td>${esc(x.action)}</td></tr>`).join('')}</table></div>
        <div class="narrow">${findingCards(f)}</div>`;
    }
    $('check').innerHTML = toggle + body;
  }
  $('check').addEventListener('click', (e) => { const b = e.target.closest('button[data-src]'); if (!b) return; state.source = b.dataset.src; render(state.source === 'broken' ? 'first-finding' : null); if (state.source === 'broken') $('check-section').scrollIntoView({ block: 'start' }); });

  // ---------- who gives ----------
  function renderWho(r) {
    const by = {};
    const add = (jid, k, n) => { (by[jid] = by[jid] || { move: 0, train: 0, out: 0 })[k] += n; };
    for (const x of r.plan.move) add(x.job_id, 'move', 1);
    for (const x of r.plan.train) add(x.job_id, 'train', 1);
    for (const b of r.backfill) for (const f of b.from) add(f.job_id, 'out', f.people);
    const rows = Object.entries(by).map(([j, v]) => ({ j, ...v, total: v.move + v.train + v.out, cap: r.release_cap.per_job[j] })).sort((a, b) => b.total - a.total || (a.j < b.j ? -1 : 1));
    if (!rows.length) { $('who').innerHTML = '<p>Nobody moves under these settings.</p>'; return; }
    const scale = Math.max(...rows.map(x => Math.max(x.total, x.cap)), 1);
    $('who').innerHTML = `<div class="legend" style="margin-bottom:6px"><span><i class="sw move"></i>Moves to advisor</span><span><i class="sw train"></i>Trains for advisor</span><span><i class="sw out"></i>Refills another seat</span><span><i class="sw empty"></i>Release cap</span></div>` +
      rows.slice(0, 12).map(x => `<div class="give"><div>${esc(data.jobs[x.j].title)}</div><div class="track"><i class="move" style="width:${x.move / scale * 100}%"></i><i class="train" style="width:${x.train / scale * 100}%"></i><i class="out" style="width:${x.out / scale * 100}%"></i><span class="cap" style="left:${x.cap / scale * 100}%"></span></div><div class="num">${x.total} of ${x.cap}</div></div>`).join('') +
      (rows.length > 12 ? `<div class="small">${rows.length - 12} more jobs give people; see the evidence below.</div>` : '') +
      `<p class="small">${esc(r.narrative.refill)}</p>`;
  }
  function renderAdoption(r) {
    const onList = r.answer.move + r.answer.train;
    const advJobs = new Set(r.plan.move.concat(r.plan.train).map(x => x.job_id)); const refJobs = new Set(r.backfill.flatMap(b => b.from.map(f => f.job_id)));
    const roles = { advisor: advJobs.size, extra: [...refJobs].filter(j => !advJobs.has(j)).length };
    $('adoption').innerHTML = onList === 0 ? '' : `<h3>Making it stick: the adoption plan for this run</h3>
      <ol class="plain">
        <li><strong>Before anything goes out.</strong> The bank names one change and communications lead. Without that owner, the list stays a spreadsheet.</li>
        <li><strong>Managers first (${roles.advisor} job types lose people to the advisor plan${roles.extra ? `, ${roles.extra} more to refills` : ''}).</strong> Each manager confirms the timing and sees who could refill their seats (${r.backfill_summary.allocated} of ${r.backfill_summary.vacated} can be refilled within the cap).</li>
        <li><strong>Then the people (${onList} on the list).</strong> Each is invited and decides. The ${r.answer.train} trainees get their shortest path (${fmt(r.time.course_hours_total)} course hours in all, longest ${r.time.longest_training_weeks} weeks).</li>
        <li><strong>What "adopted" means.</strong> Managers who confirmed on time, people who accepted, courses finished, licence exams passed, vacated seats refilled. Reviewed weekly with the change lead for the ${S.months} months. Targets are set with the bank.</li>
      </ol>`;
  }

  // ---------- details for the nerds ----------
  function renderNerds(r) {
    const { rows: impactRows } = liveImpact();
    const impactBy = Object.fromEntries(impactRows.map(x => [x.job_id, x]));
    const byJob = {};
    for (const x of r.plan.move) (byJob[x.job_id] = byJob[x.job_id] || { move: 0, train: 0 }).move++;
    for (const x of r.plan.train) (byJob[x.job_id] = byJob[x.job_id] || { move: 0, train: 0 }).train++;
    const groupsByJob = {};
    for (const [g, rows] of Object.entries(r.group_rows)) for (const x of rows) { const j = x.job_id || data.target.job_id; (groupsByJob[j] = groupsByJob[j] || { in_seat: 0, move_now: 0, train: 0, too_far: 0 })[g]++; }
    const jobRows = Object.values(data.jobs).sort((a, b) => ((byJob[b.job_id] ? byJob[b.job_id].move + byJob[b.job_id].train : 0) - (byJob[a.job_id] ? byJob[a.job_id].move + byJob[a.job_id].train : 0)) || b.headcount - a.headcount)
      .map(j => { const g = groupsByJob[j.job_id] || {}; const p = byJob[j.job_id] || { move: 0, train: 0 }; return `<tr><td>${esc(j.title)}</td><td class="num">${j.headcount}</td><td>${esc(j.onet_title)} <span class="tag">${j.onet_code}</span></td><td class="num">${j.near_index === null ? 'not listed' : j.near_index}</td><td class="num">${j.dwa_overlap_exact} / ${j.dwa_overlap_group}</td><td class="num">${g.move_now || 0} / ${g.train || 0} / ${g.too_far || 0}</td><td class="num"><strong>${p.move} / ${p.train}</strong> of cap ${r.release_cap.per_job[j.job_id]}</td></tr>`; }).join('');
    const personRow = (x, kind) => `<tr><td class="mono">${x.employee_id}</td><td>${esc(data.jobs[x.job_id].title)}</td><td class="num">${x.near_index}</td><td class="num">${x.ready}${x.ready_after !== undefined ? ' → ' + x.ready_after : ''} of ${nDwas}</td><td>${kind === 'train' ? ((x.courses.length ? x.courses.map(c => esc(data.courses[c].title) + ' (' + data.courses[c].hours + 'h)').join('; ') : 'already at the threshold') + (x.needs_licence ? '; licence' : '')) : 'licensed ' + Object.values(x.licence_dates).join(', ')}</td><td class="num">${kind === 'train' ? x.weeks : 0}</td></tr>`;
    const bf = r.backfill.map(b => `<tr><td>${esc(b.title)}</td><td class="num">${b.seats_left}</td><td class="num">${b.candidates}</td><td class="num">${b.available}</td><td class="num">${b.allocated}${b.unfilled ? ' <span class="bad">(' + b.unfilled + ' unrefilled)</span>' : ''}</td><td>${b.from.slice(0, 4).map(f => esc(f.title) + ' (' + f.people + ')').join(', ') || '–'}</td></tr>`).join('');
    const sens = HMT.sensitivity(data, S).map(s => `<tr><td>${esc(s.setting)} = ${s.value}</td><td class="num">${s.move}</td><td class="num">${s.train}</td><td class="num">${s.hire}</td><td class="num">${s.shortfall}</td><td class="num">${s.shift}</td></tr>`).join('');
    const links = data.link_suggestions.map(sg => { const j = data.jobs[sg.job_id]; const im = impactBy[sg.job_id];
      const alt = im ? (im.alts.length ? im.alts.slice().sort((a, b) => b.moved - a.moved).map(a => `${esc(a.title)}: ${a.moved ? '<strong>' + a.moved + ' people</strong>' : 'no change'}`).join('<br>') : 'none to test') : 'the seat itself; not tested';
      return `<tr><td>${esc(j.title)}</td><td>${sg.reported_title_codes.join(', ') || '–'}</td><td>${sg.jobbert_top.map(t => esc(t.title) + ' (' + t.score + ')').join('; ')}</td><td><strong>${esc(j.onet_title)}</strong></td><td style="font-size:12.5px">${alt}</td><td style="font-size:12.5px">${esc(j.link_note)}</td></tr>`; }).join('');
    const dwas = data.target.dwas.map(d => `<li>${esc(d.name)} <span class="tag">${d.id}</span></li>`).join('');
    const market = Object.values(data.jobs).filter(j => j.market).reduce((m, j) => (m[j.onet_code] = j.market, m), {});
    const mk = Object.values(market).map(m => `<tr><td>${esc(m.soc_title)}</td><td class="num">${m.median_pay_2025_usd ? usd(m.median_pay_2025_usd) : '–'}</td><td class="num">${m.outlook_2025_35_pct === '' ? 'not rated' : m.outlook_2025_35_pct + '%'}</td><td class="num">${m.annual_openings ? fmt(m.annual_openings) : 'not rated'}</td><td><a href="${m.source_url}" target="_blank" rel="noopener">BLS</a></td></tr>`).join('');
    const ev = data.evidence;
    const live = {
      4: `A person is near when O*NET's related list for a job they hold or held names ${data.target.onet_title} at index <= ${S.near_depth}. Near and reachable: ${r.groups.move_now + r.groups.train} of ${data.people.length - r.groups.in_seat} people not already in the seat (before the release-cap check); ${r.groups.too_far} are too far or cannot be ready by the deadline.`,
      5: `${r.sentence}, with ${r.narrative.pace}. ${data.pace.filled_last_period} advisor requisitions were filled over ${data.pace.months_span} months, average ${data.pace.avg_days_to_fill} days to fill.`,
    };
    const step = (i, extra) => `<details><summary>${esc(ev[i].step)}</summary><div class="step"><div><span class="src">${esc(ev[i].source)}</span></div><div>${esc(live[i] || ev[i].detail)}${extra || ''}</div></div></details>`;
    const topImpact = impactRows[0];
    const impactNote = `<p><strong>Which links matter?</strong> Each alternative link was run through the whole decision at the current settings. ${esc(topImpact.title)} is the one to double-check: another link changes the plan for up to ${topImpact.max} people. ${impactRows.filter(x => x.max === 0).length} of ${impactRows.length} jobs show no change under any alternative.</p>`;
    const evidence =
      step(0, `<p>Details are in the data check above.</p>`) +
      step(1, `${impactNote}<div class="tw"><table><tr><th>Bank job</th><th>O*NET reported-title codes</th><th>JobBERT-v2 top three (score)</th><th>Confirmed</th><th>If the link were another one (people whose plan changes)</th><th>Reviewer's note</th></tr>${links}</table></div>`) +
      step(2, `<h3>${esc(data.target.onet_title)}: the ${nDwas} work activities every candidate is measured against</h3><ul class="plain">${dwas}</ul><h3>Each bank job, its occupation and its overlap with the advisor job (exact wording / same O*NET group)</h3><div class="tw"><table><tr><th>Job</th><th class="num">People</th><th>Occupation</th><th class="num">Advisor at index</th><th class="num">Overlap</th><th class="num">now / train / far</th><th class="num">In plan: move / train</th></tr>${jobRows}</table></div>`) +
      step(3, `<p>Example: a loan officer's job covers ${data.jobs.J007.dwa_overlap_exact} of the ${nDwas} advisor activities by exact wording and ${data.jobs.J007.dwa_overlap_group} by O*NET group; a teller's covers ${data.jobs.J001.dwa_overlap_exact} and ${data.jobs.J001.dwa_overlap_group}. Courses add activities only where a reviewer approved the tag with a quote from the course description (${Object.values(data.courses).filter(c => c.teaches.length).length} of ${Object.keys(data.courses).length} courses teach an advisor activity).</p>`) +
      step(4, `<p>O*NET's closest occupations to ${esc(data.target.onet_title)}: ${data.target.related.slice(0, 10).map(x => esc(x.title) + ' (' + x.index + ')').join(', ')}. A teller's list does not name it; it names New Accounts Clerks and Securities Sales Agents, which is why tellers can refill banker seats.</p>`) +
      step(5, `<h3>Move now (${r.plan.move.length})</h3><div class="tw"><table><tr><th>ID</th><th>Job</th><th class="num">Near</th><th class="num">Ready</th><th>Licences on file</th><th class="num">Weeks</th></tr>${r.plan.move.map(x => personRow(x, 'move')).join('')}</table></div>
        <h3>Train, shortest path first (${r.plan.train.length} of ${r.groups.train} who could; ${r.release_cap.candidates_held_back} held back by the release cap)</h3><p class="small">Each person gets the cheapest set of catalogue courses, by hours, that lifts them to ${S.ready_min} shown activities; someone already at ${S.ready_min} gets no course, only the licence if missing.</p><details><summary>Show the ${r.plan.train.length} rows</summary><div class="tw"><table><tr><th>ID</th><th>Job</th><th class="num">Near</th><th class="num">Ready → after</th><th>Shortest path: courses, licence</th><th class="num">Weeks</th></tr>${r.plan.train.map(x => personRow(x, 'train')).join('')}</table></div></details>
        <h3>Seats the plan empties, and who is allocated to refill them</h3><p class="small">Candidates are people whose job's occupation lists the vacated occupation within the near depth and who are not already moving. Available excludes people already allocated elsewhere and people from jobs that have reached their release cap. ${esc(r.narrative.refill)}</p><div class="tw"><table><tr><th>Job</th><th class="num">Seats left</th><th class="num">Eligible people</th><th class="num">Can leave (cap)</th><th class="num">Allocated</th><th>Allocated from</th></tr>${bf || '<tr><td colspan="6">No seat is vacated.</td></tr>'}</table></div>
        <h3>Move each HR setting one step from the current settings: how far does the answer shift?</h3><div class="tw"><table><tr><th>Setting</th><th class="num">Move</th><th class="num">Train</th><th class="num">Hire</th><th class="num">Empty</th><th class="num">Shift</th></tr>${sens}</table></div>`) +
      step(6, `<div class="tw"><table><tr><th>Occupation</th><th class="num">Median pay 2025</th><th class="num">Outlook 2025–35</th><th class="num">Openings a year</th><th>Source</th></tr>${mk}</table></div>`);
    const st = data.score_test;
    const score = st ? `<div class="tw"><table><tr><th>Score</th><th class="num">Found, out of 10</th></tr>${Object.entries(st.results).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${v}</td></tr>`).join('')}</table></div>
        <p>${st.targets} occupations tested. For the advisor job, O*NET's closest eight are: ${st.advisor_onet_top8.map(esc).join('; ')}. ${Object.entries(st.advisor_top8).map(([k, v]) => `<br><strong>${esc(k)}</strong> put first: ${v.slice(0, 5).map(esc).join('; ')}.`).join('')}</p>` : '';
    const enterprise = `<div class="tw"><table><tr><th>Part</th><th>In this practice model</th><th>In a real TechWolf engagement</th></tr>
      <tr><td>Data in</td><td>Sample files in TechWolf's published formats, checked at the door</td><td>Standard connector (Workday, SuccessFactors, Cornerstone) or the same file route for Oracle, plus work data: tickets, projects, notes</td></tr>
      <tr><td>Skills</td><td>Public work activities tied to standard occupations; a reviewed link table</td><td>TechWolf infers skills from the customer's own data with its models; HSBC reports four to five thousand</td></tr>
      <tr><td>Job descriptions</td><td>A reviewer writes each job-to-occupation link by hand, with the title experiment showing which ones matter</td><td>TechWolf's tools draft better job descriptions from the customer's own data, so the title mess is fixed at the source, then reviewed by a person</td></tr>
      <tr><td>Near and ready</td><td>O*NET's related list and activity counts</td><td>Skill-profile matching against the job's validated skills</td></tr>
      <tr><td>Market</td><td>BLS pay and outlook by occupation</td><td>Market Intelligence from live postings</td></tr>
      <tr><td>Agent layer</td><td>None yet; the run is plain code</td><td>MCP connector tools (job_architecture, job_skills, match_employee, courses, market_search…): read-only, a reason on every call, logged</td></tr>
      <tr><td>Out to systems</td><td>This page and the PDF report</td><td>Shortlist and course assignments land in the HR and learning systems the bank already uses; no new portal</td></tr></table></div>
      <h3>Seven habits that make it production grade (what is built, what is next)</h3>
      <ol class="plain">
        <li><strong>Built.</strong> Files are checked at the door and a failed delivery blocks the run. Five planted mistakes, five findings, each with a corrective action.</li>
        <li><strong>Built.</strong> Every number links to its source rows, version and date.</li>
        <li><strong>Built.</strong> Code does the sums; the only text is this page's, and a test checks every number in the answer sentence is in the run.</li>
        <li><strong>Built.</strong> People decide four things: each job link, each course tag, the settings, and the final plan. The run flags what only a person can settle.</li>
        <li><strong>Built in part.</strong> People are IDs. <em>Next:</em> a read-only MCP server over the same tables with a reason on every call and a log of inputs, never results, so the HR lead's AI assistant can ask follow-up questions.</li>
        <li><strong>Next.</strong> A path for each failure: if the market feed is down, run on cached BLS data and say so; if the licence file is missing, hold every move and say why.</li>
        <li><strong>Built.</strong> A fixed test set runs before every change: the door check, refused and extreme inputs, the cap on every job, an independent recomputation from the raw files, and the browser's run matching the Python run.</li>
      </ol>`;
    const feedback = `<ul class="plain">
      <li>The link step. Would a solutions consultant at TechWolf treat the job-to-occupation link as a one-time reviewed table, or is that what the product's skill inference replaces entirely?</li>
      <li>The release cap. Is a per-job cap how an HR lead would state the constraint, or do they think in terms of branch coverage and dates?</li>
      <li>The integration design (file route for a bank on Oracle). What would you ask the bank's data team first that I did not?</li>
      <li>The three scenarios. Are "lowest total cost", "lowest disruption" and "balanced" the alternatives a CHRO would want side by side?</li>
      <li>The honest limits. Is there a limit a customer would raise that I missed?</li></ul>`;
    $('nerds').innerHTML = `
      <details class="panel"><summary>Evidence behind every number</summary><p class="small">Open a step to see the rows and sources behind the number.</p>${evidence}</details>
      <details class="panel"><summary>What this answer cannot tell you</summary><ul class="plain">${data.cannot_tell.map(t => `<li>${esc(t.replace('{{impact}}', impactText()))}</li>`).join('')}</ul></details>
      <details class="panel"><summary>How do you know a match is right? The score test</summary><p>Before trusting any closeness score, each one was tested against O*NET's own expert-reviewed list of related occupations. None reproduces it, so the run uses O*NET's list for <em>near</em> and uses scores only to suggest links.</p>${score}</details>
      <details class="panel"><summary>What is real, what stands in, and how this becomes enterprise grade</summary>${enterprise}</details>
      <details class="panel"><summary>Where I would want your feedback</summary>${feedback}</details>`;
  }

  // ---------- control ----------
  const impactText = () => HMTV.impactText(view.impact.rows);
  function setBlocked(on, n) {
    $('blocked-bar').style.display = on ? 'block' : 'none';
    if (on) $('blocked-text').textContent = `Data check failed: ${n} findings. No answer was produced.`;
    for (const id of ['compare-section', 'lab-section', 'who-section', 'nerds-section']) $(id).style.display = on ? 'none' : '';
  }
  function invalidate() { token++; clearTimeout(timer); state.pending = false; exportState(); }
  let token = 0, timer = null;
  function focusAfter(id) {
    if (!id) return;
    let el = null;
    if (id === 'first-finding') { const c = $('first-finding'); el = c && c.offsetParent !== null ? c : document.querySelector('.tw.wide'); }
    else if (id.startsWith('bar:')) el = document.querySelector(`.hbar[data-job="${id.slice(4)}"]`);
    else el = $(id);
    if (el) el.focus({ preventScroll: id !== 'first-finding' });
  }
  function render(focusId) {
    token++; const my = token; clearTimeout(timer);
    renderCheck();
    const found = activeFindings();
    if (found) {
      state.pending = false; view = null;
      setBlocked(true, found.length);
      for (const id of ['scenarios', 'lab', 'who', 'adoption', 'nerds']) $(id).innerHTML = '';
      $('hero').innerHTML = `<div class="block" role="alert" style="margin:0"><b>No answer.</b> The delivery failed the data check, so nothing was calculated: no shortlist, no cost, no scenarios, no report for the current plan. Fix the ${found.length} finding${found.length === 1 ? '' : 's'} below and resend.</div>`;
      exportState(); focusAfter(focusId); return;
    }
    setBlocked(false);
    let r;
    try { r = HMT.decide(data, S); } catch (e) { $('errors').textContent = e.message; $('errors').style.display = 'block'; return; }
    renderHero(r);
    state.pending = true; exportState(); $('lab').style.opacity = .5;
    timer = setTimeout(() => {
      if (my !== token) return;
      view = HMTV.build(data, S, { job: state.job, alt: state.alt });
      if (my !== token) return;
      state.job = view.selected.job; state.alt = view.selected.alt;
      renderScenarios(view.scenarios); renderWho(view.r); renderAdoption(view.r); renderLab(); renderNerds(view.r);
      $('lab').style.opacity = 1; state.pending = false; exportState(); focusAfter(focusId);
      if (focusId && focusId !== 'first-finding' && view.compare) announce(`${view.compare.lead}. ${view.compare.sentence}`);
    }, 40);
  }
  commitDrafts(); render();
})();
