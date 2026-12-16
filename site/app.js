// Renders the answer page from data.json and the decision run in decide.js. No framework, no build step.
(async function () {
  const data = await (await fetch('data.json')).json();
  const $ = (id) => document.getElementById(id);
  const fmt = (n) => Number(n).toLocaleString('en-US');
  const usd = (n) => '$' + fmt(Math.round(n));
  const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const S = Object.assign({}, data.settings);
  const KEYS = ['seats', 'months', 'cost_external_hire_usd', 'cost_training_per_person_usd', 'cost_backfill_per_seat_usd', 'licence_study_weeks', 'near_depth', 'ready_min', 'release_cap_pct', 'study_hours_per_week', 'hires_per_month'];
  const NAMES = { seats: 'seats', months: 'months', cost_external_hire_usd: 'cost of an outside hire', cost_training_per_person_usd: 'cost of training one person', cost_backfill_per_seat_usd: 'backfill allowance per seat', licence_study_weeks: 'licence study weeks', near_depth: 'near depth', ready_min: 'ready threshold', release_cap_pct: 'release cap', study_hours_per_week: 'study hours a week', hires_per_month: 'hires a month' };
  S.hires_per_month = data.pace.hires_per_month;
  const qs = new URLSearchParams(location.search);
  for (const k of KEYS) if (qs.has(k)) S[k] = parseFloat(qs.get(k));
  const nDwas = data.target.dwas.length;
  const bound = (k) => { const b = HMT.BOUNDS[k]; return [b[0], k === 'ready_min' ? nDwas : b[1]]; };

  $('subtitle').textContent = `${data.bank}. One client engagement, start to finish: map the systems, design the integration, define the scope, explain it to the CHRO. Built ${data.built.slice(0, 10)} on ${data.sources.onet}, ${data.sources.jobbert} and the BLS Occupational Outlook Handbook.`;
  $('footer').innerHTML = `${esc(data.label)} O*NET data: ${esc(data.sources.onet)}, used under the <a href="https://www.onetcenter.org/license_db.html">CC BY 4.0 license</a>; O*NET® is a trademark of the U.S. Department of Labor, Employment and Training Administration. JobBERT-v2 is TechWolf's open model (MIT). BLS figures: Occupational Outlook Handbook, retrieved 2026-12-14. Every number on this page comes from the run in <span class="mono">decide.js</span>, which mirrors <span class="mono">hmt/decision.py</span>; a test checks they agree.`;

  function inp(k, step, w) { const [lo, hi] = bound(k); return `<input type="number" step="${step || 1}" min="${lo}" max="${hi}" data-k="${k}" value="${S[k]}" title="${esc(NAMES[k])}: ${lo} to ${hi}"${w ? ` style="width:${w}"` : ''}>`; }
  $('ask').innerHTML = `
    <div>"We need ${inp('seats')} more <strong>${esc(data.target.title)}</strong>s in ${inp('months')} months in ${esc(data.settings.place)}. Do we hire them, move people we already have, or train people?"</div>
    <div class="small">The bank's own figures: one outside hire costs ${inp('cost_external_hire_usd', 1000, '7em')} dollars; training one person costs ${inp('cost_training_per_person_usd', 500, '6em')} dollars; refilling a vacated seat internally is allowed ${inp('cost_backfill_per_seat_usd', 500, '6em')} dollars (optional, shown separately); the licence takes ${inp('licence_study_weeks')} weeks of study; hiring pace ${inp('hires_per_month', 0.1)} hires a month (the bank's past pace is ${data.pace.hires_per_month}, from its requisition dates; type another to assume a faster recruiter).<br>
    The HR lead's two settings: <em>near</em> means O*NET lists the advisor job within the ${inp('near_depth')} closest related occupations (of 20); <em>ready</em> means ${inp('ready_min')} of the advisor's ${data.target.dwas.length} work activities already shown. Constraints: at most ${inp('release_cap_pct')}% of any job's headcount can leave it; people study ${inp('study_hours_per_week')} hours a week.</div>`;
  function check() {
    const errs = [];
    for (const k of KEYS) { const [lo, hi] = bound(k); const v = S[k]; if (typeof v !== 'number' || isNaN(v)) errs.push(`${NAMES[k]}: enter a number`); else if (v < lo || v > hi) errs.push(`${NAMES[k]}: must be between ${lo} and ${hi}`); else if (['seats', 'months', 'near_depth', 'ready_min'].includes(k) && v !== Math.floor(v)) errs.push(`${NAMES[k]}: whole number`); }
    document.querySelectorAll('#ask input').forEach(i => { const k = i.dataset.k; const [lo, hi] = bound(k); i.classList.toggle('bad', typeof S[k] !== 'number' || isNaN(S[k]) || S[k] < lo || S[k] > hi); });
    $('errors').innerHTML = errs.length ? `<strong>The page keeps the last valid answer.</strong> ${errs.map(esc).join('; ')}.` : '';
    $('errors').style.display = errs.length ? 'block' : 'none';
    return errs.length === 0;
  }
  $('ask').addEventListener('input', (e) => { const k = e.target.dataset.k; if (!k) return; S[k] = parseFloat(e.target.value); if (check()) render(); });
  $('reset-btn').onclick = () => { for (const k of KEYS) S[k] = data.settings[k]; S.hires_per_month = data.pace.hires_per_month; document.querySelectorAll('#ask input').forEach(i => i.value = S[i.dataset.k]); check(); render(); };
  $('deck-btn').onclick = () => { if (!check()) return; const p = new URLSearchParams(); for (const k of KEYS) p.set(k, S[k]); window.open('deck.html?' + p.toString(), '_blank'); };

  function render() {
    let r;
    try { r = HMT.decide(data, S); } catch (e) { $('errors').textContent = e.message; $('errors').style.display = 'block'; return; }
    const seats = S.seats;
    $('answer').textContent = r.sentence + '.';
    const dn = r.do_nothing, bs = r.backfill_summary;
    const paceNote = dn.pace_assumed ? `<span class="assumed">Assumed pace ${dn.pace_per_month} a month: ${dn.hires_by_deadline} hires by the deadline. The bank's past pace is ${dn.pace_history}.</span>` : `At the bank's past pace of ${dn.pace_per_month} a month, ${dn.hires_at_past_pace} arrive in ${S.months} months.`;
    $('sub-answer').innerHTML = `
      <div class="card"><div class="label">If we do nothing${dn.pace_assumed ? ' (at the past pace)' : ''}</div><div class="big">${dn.gap} of ${seats}</div>seats are still empty at the deadline. ${paceNote}</div>
      <div class="card"><div class="label">Seats movers and trainees leave</div><div class="big">${bs.vacated}</div>${esc(r.narrative.refill)}</div>
      <div class="card"><div class="label">Cost in the bank's numbers</div><div class="big">${usd(r.cost.total)}</div>train ${usd(r.cost.train)} + hire ${usd(r.cost.hire)} for ${r.cost.filled_seats} filled seats (${usd(r.cost.per_filled_seat)} a seat), against ${usd(r.cost.same_outcome_all_hire)} to hire the same ${r.cost.filled_seats} outside. Optional backfill allowance for the ${bs.vacated} vacated seats: ${usd(r.cost.backfill_optional)}, total ${usd(r.cost.total_with_backfill)}.${r.answer.shortfall ? ' The ' + r.answer.shortfall + ' empty seats have no cost here; they are the cost.' : ''}</div>
      <div class="card"><div class="label">Time</div><div class="big">${r.time.longest_training_weeks} wk</div>longest training path (${fmt(r.time.course_hours_total)} course hours across ${r.answer.train} trainees, shortest qualifying path each); ${r.time.weeks_available} weeks to the deadline; ${r.time.avg_days_to_fill} days average time to fill a hire.</div>
      ${r.flags.map(f => `<div class="card flag"><div class="label">A person decides: ${esc(f.flag)}</div>${esc(f.text)}</div>`).join('')}`;
    const onList = r.answer.move + r.answer.train;
    $('adoption').innerHTML = onList === 0 ? '' : `<h3>Making it stick: the adoption plan for this run</h3>
      <p class="small">The numbers can be right and the plan still fail if the people involved are not brought along, so the plan names who does what before any list leaves HR. Counts come from the run above; targets are agreed with the bank, not invented here.</p>
      <ol class="plain">
        <li><strong>Before anything goes out.</strong> The bank names one change and communications lead. Without that owner, the list is a spreadsheet, not a programme.</li>
        <li><strong>Managers first (${r.backfill_summary.jobs} jobs lose people).</strong> Each manager confirms the timing and sees who could refill their seats (${r.backfill_summary.allocated} of ${r.backfill_summary.vacated} seats can be refilled from nearby jobs).</li>
        <li><strong>Then the people (${onList} on the list).</strong> Each is invited and decides. The ${r.answer.train} trainees get their shortest path (${fmt(r.time.course_hours_total)} course hours in all, longest ${r.time.longest_training_weeks} weeks).</li>
        <li><strong>What "adopted" means.</strong> Managers who confirmed on time, people who accepted, courses finished, licence exams passed, vacated seats refilled. Reviewed weekly with the change lead for the ${S.months} months.</li>
        <li><strong>What stops it.</strong> If the change lead is unnamed, or managers hold back people beyond the release cap, the run's answer is not the plan. The cap (${S.release_cap_pct}% of a job) and the manager step are the guardrails.</li>
      </ol>`;
    const sc = HMT.scenarios(data, S);
    $('scenarios').innerHTML = `<h3>Three ways to close every seat, against the current settings</h3>
      <table><tr><th>Scenario</th><th>How</th><th class="num">Release cap</th><th class="num">Hires a month</th><th class="num">Move</th><th class="num">Train</th><th class="num">Hire</th><th class="num">Empty</th><th class="num">Seats vacated</th><th class="num">Direct cost</th><th class="num">With backfill</th><th class="num">Longest path</th></tr>
      ${sc.map((x, i) => `<tr${i === 0 ? ' class="current"' : ''}><td><strong>${esc(x.name)}</strong></td><td class="small">${esc(x.why)}</td><td class="num">${x.release_cap_pct}%</td><td class="num">${x.hires_per_month}${x.pace_assumed ? '<span class="assumed"> assumed</span>' : ''}</td><td class="num">${x.move}</td><td class="num">${x.train}</td><td class="num">${x.hire}</td><td class="num">${x.shortfall}</td><td class="num">${x.vacated}${x.backfill_unfilled ? ' (' + x.backfill_unfilled + ' unrefilled)' : ''}</td><td class="num">${usd(x.cost_total)}</td><td class="num">${usd(x.cost_with_backfill)}</td><td class="num">${x.longest_training_weeks} wk</td></tr>`).join('')}</table>
      <p class="small">Each row is a full rerun of the same code with different settings. The three alternatives start from the bank's past pace of ${data.pace.hires_per_month}; "assumed" marks a pace above it that recruiting would have to deliver. The table shows the trade-off; management picks the row, and the page can be set to it by typing its cap and pace above.</p>`;

    // evidence
    const byJob = {};
    for (const x of r.plan.move) (byJob[x.job_id] = byJob[x.job_id] || { move: 0, train: 0 }).move++;
    for (const x of r.plan.train) (byJob[x.job_id] = byJob[x.job_id] || { move: 0, train: 0 }).train++;
    const groupsByJob = {};
    for (const [g, rows] of Object.entries(r.group_rows)) for (const x of rows) { const j = x.job_id || data.target.job_id; (groupsByJob[j] = groupsByJob[j] || { in_seat: 0, move_now: 0, train: 0, too_far: 0 })[g]++; }
    const jobRows = Object.values(data.jobs).sort((a, b) => (byJob[b.job_id]?.move + byJob[b.job_id]?.train || 0) - (byJob[a.job_id]?.move + byJob[a.job_id]?.train || 0) || b.headcount - a.headcount)
      .map(j => { const g = groupsByJob[j.job_id] || {}; const p = byJob[j.job_id] || { move: 0, train: 0 }; return `<tr><td>${esc(j.title)}</td><td class="num">${j.headcount}</td><td>${esc(j.onet_title)} <span class="tag">${j.onet_code}</span></td><td class="num">${j.near_index === null ? 'not listed' : j.near_index}</td><td class="num">${j.dwa_overlap_exact} / ${j.dwa_overlap_group}</td><td class="num">${g.move_now || 0} / ${g.train || 0} / ${g.too_far || 0}</td><td class="num"><strong>${p.move} / ${p.train}</strong> of cap ${r.release_cap.per_job[j.job_id]}</td></tr>`; }).join('');
    const personRow = (x, kind) => `<tr><td class="mono">${x.employee_id}</td><td>${esc(data.jobs[x.job_id].title)}</td><td class="num">${x.near_index}</td><td class="num">${x.ready}${x.ready_after !== undefined ? ' → ' + x.ready_after : ''} of ${data.target.dwas.length}</td><td>${kind === 'train' ? ((x.courses.length ? x.courses.map(c => esc(data.courses[c].title) + ' (' + data.courses[c].hours + 'h)').join('; ') : 'already at the threshold') + (x.needs_licence ? '; licence' : '')) : 'licensed ' + Object.values(x.licence_dates).join(', ')}</td><td class="num">${kind === 'train' ? x.weeks : 0}</td></tr>`;
    const bf = r.backfill.map(b => `<tr><td>${esc(b.title)}</td><td class="num">${b.seats_left}</td><td class="num">${b.candidates}</td><td class="num">${b.allocated}${b.unfilled ? ' <span class="bad">(' + b.unfilled + ' unrefilled)</span>' : ''}</td><td>${b.from.slice(0, 4).map(f => esc(f.title) + ' (' + f.people + ')').join(', ') || '–'}</td></tr>`).join('');
    const sens = HMT.sensitivity(data, S).map(s => `<tr><td>${esc(s.setting)} = ${s.value}</td><td class="num">${s.move}</td><td class="num">${s.train}</td><td class="num">${s.hire}</td><td class="num">${s.shortfall}</td><td class="num">${s.shift}</td></tr>`).join('');
    const impactBy = Object.fromEntries(data.link_impact.map(x => [x.job_id, x]));
    const links = data.link_suggestions.map(sg => { const j = data.jobs[sg.job_id]; const im = impactBy[sg.job_id];
      const alt = im ? (im.alternatives.length ? im.alternatives.slice().sort((a, b) => b.people_moved - a.people_moved).map(a => `${esc(a.title)}: ${a.people_moved ? '<strong>' + a.people_moved + ' people</strong>' : 'no change'}`).join('<br>') : 'none to test') : 'the seat itself; not tested';
      return `<tr><td>${esc(j.title)}</td><td>${sg.reported_title_codes.join(', ') || '–'}</td><td>${sg.jobbert_top.map(t => esc(t.title) + ' (' + t.score + ')').join('; ')}</td><td><strong>${esc(j.onet_title)}</strong></td><td style="font-size:12.5px">${alt}</td><td style="font-size:12.5px">${esc(j.link_note)}</td></tr>`; }).join('');
    const impactTop = data.link_impact.slice().sort((a, b) => b.max_people_moved - a.max_people_moved);
    const impactNote = `<p><strong>Which links matter?</strong> Each alternative link was run through the whole decision at the bank's own settings. ${esc(impactTop[0].title)} is the one to double-check: another link would change the plan for up to ${impactTop[0].max_people_moved} people. ${data.link_impact.filter(x => x.max_people_moved === 0).length} of ${data.link_impact.length} jobs show no change under any alternative, so a reviewer's time goes to the first few rows, not all ${data.link_impact.length}.</p>`;
    const dwas = data.target.dwas.map(d => `<li>${esc(d.name)} <span class="tag">${d.id}</span></li>`).join('');
    const market = Object.values(data.jobs).filter(j => j.market).reduce((m, j) => (m[j.onet_code] = j.market, m), {});
    const mk = Object.values(market).map(m => `<tr><td>${esc(m.soc_title)}</td><td class="num">${m.median_pay_2025_usd ? usd(m.median_pay_2025_usd) : '–'}</td><td class="num">${m.outlook_2025_35_pct === '' ? 'not rated' : m.outlook_2025_35_pct + '%'}</td><td class="num">${m.annual_openings ? fmt(m.annual_openings) : 'not rated'}</td><td><a href="${m.source_url}" target="_blank" rel="noopener">BLS</a></td></tr>`).join('');
    const dc = data.door_check;
    const dcGood = Object.values(dc.good.files).map(f => `<tr><td class="mono">${esc(f.file)}</td><td class="num">${f.rows}</td><td class="ok">passed</td></tr>`).join('');
    const dcBad = dc.broken.findings.map(f => `<tr><td class="mono">${esc(f.file)}</td><td class="num">${f.row}</td><td>${esc(f.rule)}</td><td class="bad">${esc(f.message)}</td></tr>`).join('');
    const ev = data.evidence;
    const live = {
      4: `A person is near when O*NET's related list for a job they hold or held names ${data.target.onet_title} at index <= ${S.near_depth}. Near and reachable: ${r.groups.move_now + r.groups.train} of ${data.people.length - r.groups.in_seat} people not already in the seat (before the release-cap check); ${r.groups.too_far} are too far or cannot be ready by the deadline.`,
      5: `${r.sentence}, with ${r.narrative.pace}. ${data.pace.filled_last_period} advisor requisitions were filled over ${data.pace.months_span} months, average ${data.pace.avg_days_to_fill} days to fill.`,
    };
    const step = (i, extra) => `<details><summary>${esc(ev[i].step)}</summary><div class="step"><div><span class="src">${esc(ev[i].source)}</span></div><div>${esc(live[i] || ev[i].detail)}${extra || ''}</div></div></details>`;
    $('evidence').innerHTML =
      step(0, `<h3>This delivery</h3><table><tr><th>File</th><th class="num">Rows</th><th>Result</th></tr>${dcGood}</table><h3>The broken copy, with five planted mistakes</h3><table><tr><th>File</th><th class="num">Row</th><th>Rule</th><th>Finding</th></tr>${dcBad}</table><p class="src">Assumptions where the specification is silent: ${dc.good.assumptions.map(esc).join(' ')}</p>`) +
      step(1, `${impactNote}<table><tr><th>Bank job</th><th>O*NET reported-title codes</th><th>JobBERT-v2 top three (score)</th><th>Confirmed</th><th>If the link were another one (people whose plan changes)</th><th>Reviewer's note</th></tr>${links}</table>`) +
      step(2, `<h3>${esc(data.target.onet_title)}: the ${data.target.dwas.length} work activities every candidate is measured against</h3><ul class="plain">${dwas}</ul><h3>Each bank job, its occupation and its overlap with the advisor job (exact wording / same O*NET group)</h3><table><tr><th>Job</th><th class="num">People</th><th>Occupation</th><th class="num">Advisor at index</th><th class="num">Overlap</th><th class="num">now / train / far</th><th class="num">In plan: move / train</th></tr>${jobRows}</table>`) +
      step(3, `<p>Example: a loan officer's job covers ${data.jobs.J007.dwa_overlap_exact} of the ${data.target.dwas.length} advisor activities by exact wording and ${data.jobs.J007.dwa_overlap_group} by O*NET group; a teller's covers ${data.jobs.J001.dwa_overlap_exact} and ${data.jobs.J001.dwa_overlap_group}. Courses add activities only where a reviewer approved the tag with a quote from the course description (${Object.values(data.courses).filter(c => c.teaches.length).length} of ${Object.keys(data.courses).length} courses teach an advisor activity).</p>`) +
      step(4, `<p>O*NET's closest occupations to ${esc(data.target.onet_title)}: ${data.target.related.slice(0, 10).map(x => esc(x.title) + ' (' + x.index + ')').join(', ')}. A teller's list does not name it; it names New Accounts Clerks and Securities Sales Agents, which is why tellers can refill the seats that movers leave.</p>`) +
      step(5, `<h3>Move now (${r.plan.move.length})</h3><table><tr><th>ID</th><th>Job</th><th class="num">Near</th><th class="num">Ready</th><th>Licences on file</th><th class="num">Weeks</th></tr>${r.plan.move.map(x => personRow(x, 'move')).join('')}</table>
        <h3>Train, shortest path first (${r.plan.train.length} of ${r.groups.train} who could; ${r.release_cap.candidates_held_back} held back by the release cap)</h3><p class="small">Each person gets the cheapest set of catalogue courses, by hours, that lifts them to ${S.ready_min} shown activities; someone already at ${S.ready_min} gets no course, only the licence if missing.</p><details><summary>Show the ${r.plan.train.length} rows</summary><table><tr><th>ID</th><th>Job</th><th class="num">Near</th><th class="num">Ready → after</th><th>Shortest path: courses, licence</th><th class="num">Weeks</th></tr>${r.plan.train.map(x => personRow(x, 'train')).join('')}</table></details>
        <h3>Seats the plan empties, and who is allocated to refill them</h3><p class="small">Candidates are people whose current job's occupation lists the vacated occupation within the near depth. Each person is allocated to at most one seat, biggest hole first, nearest people first. ${esc(r.narrative.refill)}</p><table><tr><th>Job</th><th class="num">Seats left</th><th class="num">Candidates</th><th class="num">Allocated</th><th>Allocated from</th></tr>${bf || '<tr><td colspan="5">No seat is vacated.</td></tr>'}</table>
        <h3>Move each HR setting one step from the current settings: how far does the answer shift?</h3><table><tr><th>Setting</th><th class="num">Move</th><th class="num">Train</th><th class="num">Hire</th><th class="num">Empty</th><th class="num">Shift</th></tr>${sens}</table>`) +
      step(6, `<table><tr><th>Occupation</th><th class="num">Median pay 2025</th><th class="num">Outlook 2025–35</th><th class="num">Openings a year</th><th>Source</th></tr>${mk}</table>`);
    $('cannot').innerHTML = data.cannot_tell.map(t => `<li>${esc(t)}</li>`).join('');
    if (data.score_test) {
      const st = data.score_test;
      $('score').innerHTML = `<table><tr><th>Score</th><th class="num">Found, out of 10</th></tr>${Object.entries(st.results).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${v}</td></tr>`).join('')}</table>
        <p>${st.targets} occupations tested. For the advisor job, O*NET's closest eight are: ${st.advisor_onet_top8.map(esc).join('; ')}. ${Object.entries(st.advisor_top8).map(([k, v]) => `<br><strong>${esc(k)}</strong> put first: ${v.slice(0, 5).map(esc).join('; ')}.`).join('')}</p>`;
    }
    $('enterprise').innerHTML = `
      <table><tr><th>Part</th><th>In this practice model</th><th>In a real TechWolf engagement</th></tr>
      <tr><td>Data in</td><td>Sample files in TechWolf's published formats, checked at the door</td><td>Standard connector (Workday, SuccessFactors, Cornerstone) or the same file route for Oracle, plus work data: tickets, projects, notes</td></tr>
      <tr><td>Skills</td><td>Public work activities tied to standard occupations; a reviewed link table</td><td>TechWolf infers skills from the customer's own data with its models; HSBC reports four to five thousand</td></tr>
      <tr><td>Near and ready</td><td>O*NET's related list and activity counts</td><td>Skill-profile matching against the job's validated skills</td></tr>
      <tr><td>Market</td><td>BLS pay and outlook by occupation</td><td>Market Intelligence from live postings</td></tr>
      <tr><td>Agent layer</td><td>None yet; the run is plain code</td><td>MCP connector tools (job_architecture, job_skills, match_employee, courses, market_search…): read-only, a reason on every call, logged</td></tr>
      <tr><td>Job descriptions</td><td>A reviewer writes each job-to-occupation link by hand, with the link-impact table showing which ones matter</td><td>TechWolf's tools draft better job descriptions from the customer's own data, so the title mess is fixed at the source, then reviewed by a person</td></tr>
      <tr><td>Out to systems</td><td>This page and the deck</td><td>Shortlist and course assignments land in the HR and learning systems the bank already uses; no new portal</td></tr></table>
      <h3>Seven habits that make it production grade (what is built, what is next)</h3>
      <ol class="plain">
        <li><strong>Built.</strong> Files are checked at the door; a failed file never reaches the tables. Five planted mistakes, five findings.</li>
        <li><strong>Built.</strong> Every number links to its source rows, version and date.</li>
        <li><strong>Built.</strong> Code does the sums; the only text is this page's, and a test checks every number in the answer sentence is in the run.</li>
        <li><strong>Built.</strong> People decide four things: each job link, each course tag, the settings, and the final plan. The run flags what only a person can settle.</li>
        <li><strong>Built in part.</strong> People are IDs. <em>Next:</em> a read-only MCP server over the same tables with a reason on every call and a log of inputs, never results, so the HR lead's AI assistant can ask follow-up questions.</li>
        <li><strong>Next.</strong> A path for each failure: if the market feed is down, run on cached BLS data and say so; if the licence file is missing, hold every move and say why.</li>
        <li><strong>Built.</strong> A fixed test set runs before every change: the broken file must fail on its five mistakes, the sample question must return the same numbers, out-of-range inputs must be refused, extreme valid inputs must stay consistent, and the browser's run, sensitivity and scenarios must match the Python run.</li>
      </ol>`;
  }
  render();
})();
