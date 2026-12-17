// Renders the answer page from data.json and the decision run in decide.js. No framework, no build step.
// One state object (S) holds the active settings; every number on the page is derived from HMT.decide(data, S).
(async function () {
  const data = await (await fetch('data.json')).json();
  const { esc, fmt, usd, usdc, seatBar } = HMTC;
  const $ = (id) => document.getElementById(id);
  const S = Object.assign({}, data.settings);
  S.hires_per_month = data.pace.hires_per_month;
  const KEYS = ['seats', 'months', 'cost_external_hire_usd', 'cost_training_per_person_usd', 'cost_backfill_per_seat_usd', 'licence_study_weeks', 'study_hours_per_week', 'hires_per_month', 'near_depth', 'ready_min', 'release_cap_pct'];
  const NAMES = { seats: 'seats', months: 'months', cost_external_hire_usd: 'cost of an outside hire', cost_training_per_person_usd: 'cost of training one person', cost_backfill_per_seat_usd: 'backfill allowance', licence_study_weeks: 'licence study weeks', near_depth: 'near depth', ready_min: 'ready threshold', release_cap_pct: 'release cap', study_hours_per_week: 'study hours a week', hires_per_month: 'hires a month' };
  const nDwas = data.target.dwas.length;
  const bound = (k) => { const b = HMT.BOUNDS[k]; return [b[0], k === 'ready_min' ? nDwas : b[1]]; };
  const state = { source: 'clean', job: null, alt: null };
  const qs = new URLSearchParams(location.search);
  for (const k of KEYS) if (qs.has(k)) { const v = parseFloat(qs.get(k)); const [lo, hi] = bound(k); if (!isNaN(v) && v >= lo && v <= hi) S[k] = v; }

  $('subtitle').textContent = `${data.bank}. One practice engagement, start to finish, on ${data.sources.onet}, TechWolf's open JobBERT-v2 model and the BLS Occupational Outlook Handbook. Built ${data.built.slice(0, 10)}.`;
  $('footer').innerHTML = `${esc(data.label)} O*NET data: ${esc(data.sources.onet)}, used under the <a href="https://www.onetcenter.org/license_db.html">CC BY 4.0 license</a>; O*NET® is a trademark of the U.S. Department of Labor, Employment and Training Administration. JobBERT-v2 is TechWolf's open model (MIT). BLS figures: Occupational Outlook Handbook, retrieved 2026-12-14. Every number on this page comes from the run in <span class="mono">decide.js</span>, which mirrors <span class="mono">hmt/decision.py</span>; a test checks they agree, and a second test re-derives the answer from the raw files.`;

  // ---------- assumptions ----------
  const FIELDS = [
    ['The question', [['seats', 'Seats to fill', 1, ''], ['months', 'Months to the deadline', 1, '']]],
    ["The bank's numbers", [['cost_external_hire_usd', 'Cost of one outside hire ($)', 1000, ''], ['cost_training_per_person_usd', 'Cost of training one person ($)', 500, ''], ['cost_backfill_per_seat_usd', 'Backfill allowance per refilled seat ($)', 500, 'optional, shown separately'],
      ['licence_study_weeks', 'Licence study (weeks)', 1, 'Series 7 and 66'], ['study_hours_per_week', 'Study hours a week', 1, ''], ['hires_per_month', 'Hires a month', 0.1, `the bank's past pace is ${data.pace.hires_per_month}`]]],
    ["The HR lead's judgment", [['near_depth', 'Near: within the closest N related jobs (of 20)', 1, "O*NET's related list"], ['ready_min', `Ready: activities already shown (of ${nDwas})`, 1, ''], ['release_cap_pct', 'Release cap: % of a job that can leave', 5, 'applies to every job']]],
  ];
  $('fields').innerHTML = FIELDS.map(([g, fs]) => `<div class="fgroup">${esc(g)}</div>` + fs.map(([k, label, step, hint]) => { const [lo, hi] = bound(k); return `<div class="field"><label for="f_${k}">${esc(label)}</label><input id="f_${k}" type="number" inputmode="decimal" step="${step}" min="${lo}" max="${hi}" data-k="${k}" value="${S[k]}"><div class="hint">${esc(hint)}${hint ? ' · ' : ''}${lo} to ${hi}</div></div>`; }).join('')).join('');
  function check() {
    const errs = [];
    for (const k of KEYS) { const [lo, hi] = bound(k); const v = S[k]; if (typeof v !== 'number' || isNaN(v)) errs.push(`${NAMES[k]}: enter a number`); else if (v < lo || v > hi) errs.push(`${NAMES[k]}: must be between ${lo} and ${hi}`); else if (['seats', 'months', 'near_depth', 'ready_min'].includes(k) && v !== Math.floor(v)) errs.push(`${NAMES[k]}: whole number`); }
    document.querySelectorAll('#fields input').forEach(i => { const k = i.dataset.k; const [lo, hi] = bound(k); i.classList.toggle('bad', typeof S[k] !== 'number' || isNaN(S[k]) || S[k] < lo || S[k] > hi); });
    $('errors').innerHTML = errs.length ? `<strong>The page keeps the last valid answer.</strong> ${errs.map(esc).join('; ')}.` : '';
    $('errors').style.display = errs.length ? 'block' : 'none';
    return errs.length === 0;
  }
  function syncInputs() { document.querySelectorAll('#fields input').forEach(i => { i.value = S[i.dataset.k]; }); }
  $('fields').addEventListener('input', (e) => { const k = e.target.dataset.k; if (!k) return; S[k] = parseFloat(e.target.value); if (check()) render(); });
  $('reset-btn').onclick = () => { for (const k of KEYS) S[k] = data.settings[k]; S.hires_per_month = data.pace.hires_per_month; syncInputs(); check(); render(); };
  $('hero').addEventListener('click', (e) => { if (e.target.id === 'back-default') $('reset-btn').click(); });
  $('unblock-btn').onclick = () => { state.source = 'clean'; render(); };

  const settingsQuery = () => { const p = new URLSearchParams(); for (const k of KEYS) p.set(k, S[k]); return p.toString(); };
  const dirKey = () => JSON.stringify(S);

  // ---------- hero ----------
  function renderHero(r) {
    const a = r.answer, seats = S.seats, dn = r.do_nothing, bs = r.backfill_summary, c = r.cost;
    const dnHires = Math.min(seats, dn.hires_at_past_pace);
    const people = a.move + a.train;
    const changed = KEYS.some(k => S[k] !== (k === 'hires_per_month' ? data.pace.hires_per_month : data.settings[k]));
    $('hero').innerHTML = `${changed ? '<div class="changed">These are changed settings, not the bank\'s figures. <button class="secondary" id="back-default">Back to the bank\'s figures</button></div>' : ''}
      <div class="need">${esc(data.bank.replace(' (invented)', ''))} needs <b>${seats}</b> more ${esc(data.target.title)}s in <b>${S.months}</b> months.</div>
      <h2 class="answer">${esc(r.sentence)}.</h2>
      <div class="rowlabel">The plan</div>
      ${seatBar({ move: a.move, train: a.train, hire: a.hire, empty: a.shortfall }, seats)}
      <div class="rowlabel">If nothing changes (the bank's past hiring pace of ${dn.pace_history} a month)</div>
      ${seatBar({ hire: dnHires, empty: dn.gap }, seats, { small: true, legend: false })}
      ${dn.pace_assumed ? `<div class="small assumed" style="margin-top:6px">Plan uses an assumed pace of ${dn.pace_per_month} hires a month: ${dn.hires_by_deadline} hires by the deadline.</div>` : ''}
      <div class="kpis">
        <div class="kpi"><div class="label">Cost</div><div class="big">${usdc(c.total)}</div><div class="sub">for ${c.filled_seats} filled seats (${usd(c.per_filled_seat)} each). Hiring those ${c.filled_seats} outside: ${usdc(c.same_outcome_all_hire)}.</div></div>
        <div class="kpi"><div class="label">Time</div><div class="big">${r.time.longest_training_weeks} wk</div><div class="sub">longest training path; the deadline is ${r.time.weeks_available} weeks away.</div></div>
        <div class="kpi"><div class="label">Left behind</div><div class="big">${bs.vacated} seats</div><div class="sub">${bs.vacated ? `${bs.allocated} refilled from nearby jobs, ${bs.unfilled} stay empty. Refilling all of them adds ${usdc(c.backfill_optional)}.` : 'Nobody moves, so no seat is vacated.'}</div></div>
        <div class="kpi"><div class="label">People decide</div><div class="big">${people}</div><div class="sub">${people ? `each must want the move; ${bs.jobs} managers must agree on timing.` : 'nobody is on a list under these settings.'}</div></div>
      </div>`;
  }

  // ---------- scenarios ----------
  function renderScenarios() {
    const cur = HMT.scenarios(data, S)[0], sc = HMT.scenarios(data, S).slice(1), seats = S.seats;
    const same = (x) => x.move === cur.move && x.train === cur.train && x.hire === cur.hire && x.release_cap_pct === cur.release_cap_pct && x.hires_per_month === cur.hires_per_month;
    $('scenarios').innerHTML = sc.map((x, i) => `<div class="scard${same(x) ? ' current' : ''}">
      <h3>${esc(x.name)}${same(x) ? ' <span class="tag">showing now</span>' : ''}</h3>
      <div class="why">${esc(x.why)}</div>
      ${seatBar({ move: x.move, train: x.train, hire: x.hire, empty: x.shortfall }, seats, { small: true })}
      <div class="facts">
        <div>Direct cost <b>${usdc(x.cost_total)}</b></div><div>Restore every vacated seat <b>${usdc(x.cost_with_backfill)}</b></div>
        <div>Seats left empty in other jobs <b>${x.backfill_unfilled}</b></div><div>Longest training <b>${x.longest_training_weeks} wk</b></div>
        <div>Release cap <b>${x.release_cap_pct}%</b></div><div>Hires a month <b>${x.hires_per_month}</b>${x.pace_assumed ? ' <span class="assumed">assumed</span>' : ''}</div>
      </div>
      ${same(x) ? '' : `<button class="secondary try" data-cap="${x.release_cap_pct}" data-pace="${x.hires_per_month}">Try this</button>`}</div>`).join('');
  }
  $('scenarios').addEventListener('click', (e) => {
    const b = e.target.closest('button.try'); if (!b) return;
    S.release_cap_pct = parseFloat(b.dataset.cap); S.hires_per_month = parseFloat(b.dataset.pace);
    syncInputs(); check(); render(); window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  // ---------- job title lab ----------
  let impactCache = { key: null, val: null };
  function liveImpact() {
    const key = dirKey(); if (impactCache.key === key) return impactCache.val;
    const base = HMT.decide(data, S); const baseIds = new Set(base.plan.move.concat(base.plan.train).map(x => x.employee_id));
    const rows = data.link_impact.map(li => {
      const alts = li.alternatives.map(a => {
        const r = HMT.decide(data, S, { [li.job_id]: a.code });
        const ids = new Set(r.plan.move.concat(r.plan.train).map(x => x.employee_id));
        let enter = 0, leave = 0; ids.forEach(i => { if (!baseIds.has(i)) enter++; }); baseIds.forEach(i => { if (!ids.has(i)) leave++; });
        return { code: a.code, title: a.title, entering: enter, leaving: leave, moved: enter + leave, answer: r.answer };
      });
      return { job_id: li.job_id, title: li.title, headcount: li.headcount, chosen_code: li.chosen_code, chosen_title: li.chosen_title, alts, max: alts.reduce((m, a) => Math.max(m, a.moved), 0) };
    }).sort((a, b) => b.max - a.max || (a.title < b.title ? -1 : 1));
    impactCache = { key, val: { base, baseIds, rows } };
    return impactCache.val;
  }
  function renderLab() {
    const { base, baseIds, rows } = liveImpact();
    if (!state.job || !rows.find(r => r.job_id === state.job)) { state.job = rows[0].job_id; state.alt = null; }
    const row = rows.find(r => r.job_id === state.job);
    if (!state.alt || !row.alts.find(a => a.code === state.alt)) { const best = row.alts.slice().sort((a, b) => b.moved - a.moved)[0]; state.alt = best ? best.code : null; }
    const top = rows.filter(r => r.max > 0).slice(0, 8), maxv = Math.max(1, top[0] ? top[0].max : 1);
    const none = rows.filter(r => r.max === 0).length;
    let result = '<p><strong>Nothing to test.</strong> No other occupation is a plausible reading of this title, so there is no second reading to compare.</p>';
    if (state.alt) {
      const alt = row.alts.find(a => a.code === state.alt);
      const r2 = HMT.decide(data, S, { [row.job_id]: alt.code });
      const P0 = HMT.prepare(data), P1 = HMT.prepare(data, { [row.job_id]: alt.code });
      const ids1 = new Set(r2.plan.move.concat(r2.plan.train).map(x => x.employee_id));
      const stay = [...baseIds].filter(i => ids1.has(i)).length, leaving = [...baseIds].filter(i => !ids1.has(i)), joining = [...ids1].filter(i => !baseIds.has(i));
      const total = stay + leaving.length + joining.length || 1;
      const seg = (cls, n, w) => n ? `<div class="${cls}" style="flex:${n} 1 0">${n / total >= .08 ? `${n} ${w}` : ''}</div>` : '';
      const who = (ids, P) => ids.slice(0, 12).map(i => { const p = P.people.find(q => q.employee_id === i); return `<tr><td class="mono">${i}</td><td>${esc(data.jobs[p.job_id].title)}</td><td class="num">${p.near_index === null ? '–' : p.near_index}</td><td class="num">${p.ready_exact} of ${nDwas}</td></tr>`; }).join('');
      const tbl = (ids, P) => ids.length ? `<div class="tw"><table><tr><th>ID</th><th>Current job</th><th class="num">Near</th><th class="num">Ready</th></tr>${who(ids, P)}</table></div>${ids.length > 12 ? `<div class="small">${ids.length - 12} more not shown.</div>` : ''}` : '<div class="small">Nobody.</div>';
      const cell = (x, y) => `<td class="num${x !== y ? ' diff' : ''}">${x}</td>`;
      const rowOf = (label, f) => { const x = f(base), y = f(r2); return `<tr><td>${label}</td><td class="num">${x}</td>${cell(y, x)}</tr>`; };
      const same = joining.length === 0 && leaving.length === 0;
      const headline = same ? `Read "${esc(row.title)}" as ${esc(alt.title)}: nobody on the shortlist changes.` : `Read "${esc(row.title)}" as ${esc(alt.title)} instead of ${esc(row.chosen_title)}: ${joining.length} ${joining.length === 1 ? 'person joins' : 'people join'} the shortlist and ${leaving.length} drop off.`;
      const sameAns = base.sentence === r2.sentence;
      result = `
        <div class="shiftcap">${headline}</div>
        <div class="shift" role="img" aria-label="${stay} stay, ${leaving.length} leave, ${joining.length} join">${seg('stay', stay, 'stay')}${seg('leave', leaving.length, 'leave')}${seg('join', joining.length, 'join')}</div>
        <div class="legend"><span><i class="sw hire"></i>Stay on the list ${stay}</span>${leaving.length ? `<span><i class="sw empty"></i>Drop off ${leaving.length}</span>` : ''}${joining.length ? `<span><i class="sw out"></i>Join ${joining.length}</span>` : ''}</div>
        <p class="small">${same ? 'Nothing moves, so the numbers below are identical. This is the answer a reviewer wants to hear for a title that is not worth more review time.' : sameAns ? 'The headline answer stays the same, but the people behind it are different, and so are the cost and the refilled seats.' : 'The headline answer changes.'}</p>
        <div class="tw"><table class="cmp"><tr><th></th><th class="num">Reviewer's link: ${esc(row.chosen_title)}</th><th class="num">What if: ${esc(alt.title)}</th></tr>
          ${rowOf('Move now', x => x.answer.move)}${rowOf('Train', x => x.answer.train)}${rowOf('Hire', x => x.answer.hire)}${rowOf('Seats left empty', x => x.answer.shortfall)}${rowOf('Cost', x => usdc(x.cost.total))}${rowOf('Vacated seats refilled', x => `${x.backfill_summary.allocated} of ${x.backfill_summary.vacated}`)}${rowOf('People on the list', x => x.plan.move.length + x.plan.train.length)}<tr><td>People swapped versus the reviewer's list</td><td class="num">none</td><td class="num${same ? '' : ' diff'}">${same ? 'none' : `${leaving.length} out, ${joining.length} in`}</td></tr></table></div>
        <p class="small">Which reading would you trust? The reviewer's note for this job: ${esc(data.jobs[row.job_id].link_note)}</p>
        ${same ? '' : `<details open><summary>Who leaves (${leaving.length}) and who joins (${joining.length})</summary><h3>Drop off the list</h3>${tbl(leaving, P0)}<h3>Join the list</h3>${tbl(joining, P1)}</details>`}`;
    }
    $('lab').innerHTML = `
      <div class="controls">
        <div><label for="lab-job">Job title</label><select id="lab-job">${rows.map(r => `<option value="${r.job_id}"${r.job_id === state.job ? ' selected' : ''}>${esc(r.title)} (${r.headcount} people${r.max ? `, up to ${r.max} change` : ', no change'})</option>`).join('')}</select></div>
        <div><label for="lab-alt">Read it as</label><select id="lab-alt">${row.alts.map(a => `<option value="${a.code}"${a.code === state.alt ? ' selected' : ''}>${esc(a.title)} (${a.moved} change)</option>`).join('')}</select></div>
      </div>
      ${result}
      <h3>Which titles matter most (people whose plan changes under the worst alternative)</h3>
      ${top.map(r => `<div class="hbar${r.job_id === state.job ? ' sel' : ''}" data-job="${r.job_id}"><div>${esc(r.title)}</div><div class="track"><div class="fill" style="width:${r.max / maxv * 100}%"></div></div><div class="num">${r.max}</div></div>`).join('')}
      <div class="small">${none} of ${rows.length} jobs change nothing under any alternative, so a reviewer's time goes to the top rows. Tap a bar to try it.</div>`;
  }
  $('lab').addEventListener('change', (e) => {
    if (e.target.id === 'lab-job') { state.job = e.target.value; state.alt = null; renderLab(); }
    if (e.target.id === 'lab-alt') { state.alt = e.target.value; renderLab(); }
  });
  $('lab').addEventListener('click', (e) => { const b = e.target.closest('.hbar'); if (b) { state.job = b.dataset.job; state.alt = null; renderLab(); } });

  // ---------- data check ----------
  function renderCheck() {
    const dc = data.door_check, broken = state.source === 'broken';
    const toggle = `<div class="seg2" role="group" aria-label="Which delivery"><button data-src="clean" class="${broken ? '' : 'on'}">Clean delivery</button><button data-src="broken" class="${broken ? 'on' : ''}">Delivery with 5 planted mistakes</button></div>`;
    let body;
    if (!broken) {
      const files = Object.values(dc.good.files), rowsN = files.reduce((a, f) => a + f.rows, 0);
      body = `<div class="pass"><b>Passed.</b> ${files.length} files, ${fmt(rowsN)} rows, 0 findings. The run may start.</div>
        <details><summary>The ${files.length} files checked</summary><div class="tw"><table><tr><th>File</th><th class="num">Rows</th><th>Result</th></tr>${files.map(f => `<tr><td class="mono">${esc(f.file)}</td><td class="num">${f.rows}</td><td class="ok">passed</td></tr>`).join('')}</table></div></details>
        <p class="small">Assumptions where the specification is silent: ${dc.good.assumptions.map(esc).join(' ')}</p>`;
    } else {
      const f = dc.broken.findings, nfiles = new Set(f.map(x => x.file)).size;
      body = `<div class="block"><b>Rejected.</b> ${f.length} findings in ${nfiles} files. Nothing downstream ran: no shortlist, no cost, no scenarios. The answer above is withheld until the delivery is fixed and resent.</div>
        <div class="tw"><table><tr><th>File</th><th class="num">Row</th><th>Rule</th><th>What is wrong</th><th>Corrective action</th></tr>${f.map(x => `<tr><td class="mono">${esc(x.file)}</td><td class="num">${x.row === null ? '–' : x.row}</td><td class="mono">${esc(x.rule)}</td><td class="bad">${esc(x.message)}</td><td>${esc(x.action)}</td></tr>`).join('')}</table></div>`;
    }
    $('check').innerHTML = toggle + body;
  }
  $('check').addEventListener('click', (e) => { const b = e.target.closest('button[data-src]'); if (!b) return; state.source = b.dataset.src; render(); if (state.source === 'broken') window.scrollTo({ top: 0, behavior: 'smooth' }); });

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
    $('adoption').innerHTML = onList === 0 ? '' : `<h3>Making it stick: the adoption plan for this run</h3>
      <ol class="plain">
        <li><strong>Before anything goes out.</strong> The bank names one change and communications lead. Without that owner, the list stays a spreadsheet.</li>
        <li><strong>Managers first (${r.backfill_summary.jobs} jobs lose people).</strong> Each manager confirms the timing and sees who could refill their seats (${r.backfill_summary.allocated} of ${r.backfill_summary.vacated} can be refilled within the cap).</li>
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
        <h3>Seats the plan empties, and who is allocated to refill them</h3><p class="small">Candidates are people whose job's occupation lists the vacated occupation within the near depth and who are not already moving. Available excludes people already allocated elsewhere and people from jobs that have reached their release cap. ${esc(r.narrative.refill)}</p><div class="tw"><table><tr><th>Job</th><th class="num">Seats left</th><th class="num">Candidates</th><th class="num">Available</th><th class="num">Allocated</th><th>Allocated from</th></tr>${bf || '<tr><td colspan="6">No seat is vacated.</td></tr>'}</table></div>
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
      <details class="panel"><summary>What this answer cannot tell you</summary><ul class="plain">${data.cannot_tell.map(t => `<li>${esc(t)}</li>`).join('')}</ul></details>
      <details class="panel"><summary>How do you know a match is right? The score test</summary><p>Before trusting any closeness score, each one was tested against O*NET's own expert-reviewed list of related occupations. None reproduces it, so the run uses O*NET's list for <em>near</em> and uses scores only to suggest links.</p>${score}</details>
      <details class="panel"><summary>What is real, what stands in, and how this becomes enterprise grade</summary>${enterprise}</details>
      <details class="panel"><summary>Where I would want your feedback</summary>${feedback}</details>`;
  }

  // ---------- control ----------
  function setBlocked(on, n) {
    $('blocked-bar').style.display = on ? 'block' : 'none';
    if (on) $('blocked-text').textContent = `Data check failed: ${n} findings. No answer was produced.`;
    for (const id of ['compare-section', 'lab-section', 'who-section', 'nerds-section']) $(id).style.display = on ? 'none' : '';
  }
  let token = 0;
  function render() {
    $('report-link').href = 'report.html?' + settingsQuery();
    renderCheck();
    if (state.source === 'broken') {
      setBlocked(true, data.door_check.broken.findings.length);
      $('hero').innerHTML = `<div class="block" style="margin:0"><b>No answer.</b> The delivery failed the data check, so nothing was calculated: no shortlist, no cost, no scenarios. Fix the ${data.door_check.broken.findings.length} findings below and resend, or <button class="secondary" id="back-clean">use the clean delivery</button>.</div>`;
      $('back-clean').onclick = () => { state.source = 'clean'; render(); };
      return;
    }
    setBlocked(false);
    let r;
    try { r = HMT.decide(data, S); } catch (e) { $('errors').textContent = e.message; $('errors').style.display = 'block'; return; }
    renderHero(r); renderScenarios(); renderWho(r); renderAdoption(r);
    const my = ++token;
    $('lab').style.opacity = .5;
    setTimeout(() => { if (my !== token) return; renderLab(); renderNerds(r); $('lab').style.opacity = 1; }, 20);
  }
  check();
  render();
})();
