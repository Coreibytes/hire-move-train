// The decision run, ported from hmt/decision.py. Pure functions: decide(data, settings), sensitivity, scenarios.
// tests/test_parity.py runs this under node and compares with the Python run for several settings.
(function (root) {
  const BOUNDS = {
    seats: [1, 5000], months: [1, 120], cost_external_hire_usd: [0, 10000000], cost_training_per_person_usd: [0, 10000000],
    cost_backfill_per_seat_usd: [0, 10000000], licence_study_weeks: [0, 260], near_depth: [1, 20], ready_min: [0, 99],
    release_cap_pct: [0, 100], study_hours_per_week: [0.5, 80], hires_per_month: [0, 1000],
  };
  const INTEGER = new Set(['seats', 'months', 'near_depth', 'ready_min']);
  const popcount = (x) => { let c = 0; while (x) { x &= x - 1; c++; } return c; };

  function validate(settings, nDwas) {
    const errors = [];
    for (const [k, [lo, hi0]] of Object.entries(BOUNDS)) {
      if (!(k in settings)) continue;
      const v = settings[k];
      if (typeof v !== 'number' || Number.isNaN(v)) { errors.push(`${k}: must be a number`); continue; }
      const hi = k === 'ready_min' ? nDwas : hi0;
      if (v < lo || v > hi) errors.push(`${k}: must be between ${lo} and ${hi}, got ${v}`);
      else if (INTEGER.has(k) && v !== Math.floor(v)) errors.push(`${k}: must be a whole number, got ${v}`);
    }
    return errors;
  }

  function bestPath(missingMask, needed, courses) {
    if (needed <= 0) return [[], 0, 0];
    const n = courses.length; let best = null;
    for (let m = 1; m < (1 << n); m++) {
      let cover = 0, hours = 0, count = 0;
      for (let i = 0; i < n; i++) if ((m >> i) & 1) { cover |= courses[i][2]; hours += courses[i][1]; count++; }
      const c = popcount(cover & missingMask);
      if (c >= needed && (best === null || hours < best[1] || (hours === best[1] && count < best[3]))) best = [m, hours, c, count];
    }
    if (best === null) return null;
    const ids = []; for (let i = 0; i < n; i++) if ((best[0] >> i) & 1) ids.push(courses[i][0]);
    return [ids, best[1], best[2]];
  }

  // Rebuild what depends on the job-to-occupation links (near index, shown activities) so the page can answer
  // "what if this title were another occupation?" with the same rules as hmt/context.py. links: {job_id: onet_code}.
  const prepCache = new Map();
  function prepare(data, links) {
    const key = JSON.stringify(Object.entries(links || {}).sort());
    if (prepCache.has(data) && prepCache.get(data).key === key) return prepCache.get(data).val;
    const T = data.target.onet_code, targetIds = data.target.dwas.map(d => d.id), occ = data.occ_table;
    const code = {}; for (const jid of Object.keys(data.jobs)) code[jid] = (links && links[jid]) || data.jobs[jid].onet_code;
    const people = data.people.map(p => {
      const shown = new Set(p.course_shown);
      let near = null;
      for (const j of p.jobs_held) {
        const o = occ[code[j]];
        for (const d of o.dwas_t) shown.add(d);
        if (o.near_index !== null && (near === null || o.near_index < near)) near = o.near_index;
      }
      return { employee_id: p.employee_id, job_id: p.job_id, in_seat: code[p.job_id] === T && p.job_id === data.target.job_id, near_index: near,
        ready_exact: shown.size, missing: targetIds.filter(d => !shown.has(d)), licence_ok: p.licence_ok, licence_dates: p.licence_dates };
    });
    const val = { code, people };
    prepCache.set(data, { key, val });
    return val;
  }

  // One display rounding rule, shared with hmt/decision.py: one decimal, halves round up.
  const r1 = (x) => Math.floor(x * 10 + 0.5) / 10;

  // Deterministic min-cost maximum flow by successive shortest paths (Bellman-Ford, fixed edge order). Same steps as _min_cost_max_flow in hmt/decision.py.
  function minCostMaxFlow(nNodes, edges) {
    const graph = Array.from({ length: nNodes }, () => []); const arcs = [];
    for (const [u, v, cap, cost] of edges) { graph[u].push(arcs.length); arcs.push([v, cap, cost]); graph[v].push(arcs.length); arcs.push([u, 0, -cost]); }
    const source = 0, sink = nNodes - 1;
    for (;;) {
      const dist = new Array(nNodes).fill(null), prev = new Array(nNodes).fill(null); dist[source] = 0;
      for (let it = 0; it < nNodes; it++) {
        let changed = false;
        for (let u = 0; u < nNodes; u++) {
          if (dist[u] === null) continue;
          for (const a of graph[u]) { const [to, cap, cost] = arcs[a]; if (cap > 0 && (dist[to] === null || dist[u] + cost < dist[to])) { dist[to] = dist[u] + cost; prev[to] = a; changed = true; } }
        }
        if (!changed) break;
      }
      if (dist[sink] === null) break;
      let push = null, v = sink;
      while (v !== source) { const a = prev[v]; push = push === null ? arcs[a][1] : Math.min(push, arcs[a][1]); v = arcs[a ^ 1][0]; }
      v = sink;
      while (v !== source) { const a = prev[v]; arcs[a][1] -= push; arcs[a ^ 1][1] += push; v = arcs[a ^ 1][0]; }
    }
    return edges.map((_, i) => arcs[2 * i + 1][1]);
  }

  function decide(data, overrides, links) {
    const P = prepare(data, links);
    const s = Object.assign({}, data.settings, overrides || {});
    const targetIds = data.target.dwas.map(d => d.id);
    const errors = validate(s, targetIds.length);
    if (errors.length) throw new Error(errors.join('; '));
    const seats = Math.trunc(s.seats), months = Math.trunc(s.months);
    const nearDepth = Math.trunc(s.near_depth), readyMin = Math.trunc(s.ready_min);
    const studyHpw = s.study_hours_per_week === undefined ? 5 : s.study_hours_per_week;
    const licenceWeeks = s.licence_study_weeks;
    const weeksAvailable = months * 52 / 12;
    const hireCost = s.cost_external_hire_usd, trainCost = s.cost_training_per_person_usd;
    const backfillCost = s.cost_backfill_per_seat_usd === undefined ? 0 : s.cost_backfill_per_seat_usd;
    const releaseCap = (s.release_cap_pct === undefined ? 25 : s.release_cap_pct) / 100;
    const paceHistory = data.pace.hires_per_month;
    const pace = s.hires_per_month === undefined ? paceHistory : s.hires_per_month;
    const paceAssumed = Math.abs(pace - paceHistory) > 1e-9;

    const bit = {}; targetIds.forEach((d, i) => bit[d] = i);
    let courses = Object.entries(data.courses).map(([cid, c]) => [cid, c.hours, Array.from(new Set(c.teaches)).reduce((m, d) => d in bit ? m | (1 << bit[d]) : m, 0)]);
    courses.sort((a, b) => a[0] < b[0] ? -1 : 1);
    courses = courses.filter(c => c[2]);
    const pathCache = new Map();

    const groups = { in_seat: [], move_now: [], train: [], too_far: [] };
    for (const p of P.people) {
      if (p.in_seat) { groups.in_seat.push({ employee_id: p.employee_id }); continue; }
      const near = p.near_index !== null && p.near_index <= nearDepth;
      if (!near) { groups.too_far.push({ employee_id: p.employee_id, job_id: p.job_id, why: p.near_index === null ? 'not near' : `near index ${p.near_index} > ${nearDepth}` }); continue; }
      const needed = Math.max(0, readyMin - p.ready_exact);
      if (needed === 0 && p.licence_ok) { groups.move_now.push({ employee_id: p.employee_id, job_id: p.job_id, near_index: p.near_index, ready: p.ready_exact, licence_dates: p.licence_dates }); continue; }
      const missingMask = p.missing.reduce((m, d) => d in bit ? m | (1 << bit[d]) : m, 0);
      const key = missingMask + ':' + needed;
      if (!pathCache.has(key)) pathCache.set(key, bestPath(missingMask, needed, courses));
      const path = pathCache.get(key);
      if (path === null) { groups.too_far.push({ employee_id: p.employee_id, job_id: p.job_id, why: "not ready even after the catalogue's courses" }); continue; }
      const [ids, hours, covered] = path;
      const weeks = hours / studyHpw + (p.licence_ok ? 0 : licenceWeeks); // exact; rounded only for display
      if (weeks <= weeksAvailable + 1e-9) {
        groups.train.push({ employee_id: p.employee_id, job_id: p.job_id, near_index: p.near_index, ready: p.ready_exact, ready_after: p.ready_exact + covered, courses: ids, hours: r1(hours), weeks: r1(weeks), weeks_exact: weeks, needs_licence: !p.licence_ok });
      } else {
        groups.too_far.push({ employee_id: p.employee_id, job_id: p.job_id, why: `${Math.round(weeks)} weeks to ready, deadline ${Math.round(weeksAvailable)}` });
      }
    }
    groups.train.sort((a, b) => a.weeks_exact - b.weeks_exact || (a.employee_id < b.employee_id ? -1 : 1));
    groups.move_now.sort((a, b) => a.near_index - b.near_index || b.ready - a.ready || (a.employee_id < b.employee_id ? -1 : 1));

    const hiresByDeadline = Math.floor(pace * months + 0.5);
    const hiresHistory = Math.floor(paceHistory * months + 0.5);
    const doNothingGap = Math.max(0, seats - hiresHistory);
    const cap = {}; for (const [jid, j] of Object.entries(data.jobs)) cap[jid] = Math.floor(j.headcount * releaseCap + 1e-9);
    const taken = {}; const held = { cap: 0 };
    const take = (rows, limit) => { const out = []; for (const x of rows) { if (out.length >= limit) break; if ((taken[x.job_id] || 0) < (cap[x.job_id] || 0)) { taken[x.job_id] = (taken[x.job_id] || 0) + 1; out.push(x); } else held.cap++; } return out; };
    const move = take(groups.move_now, seats);
    const train = take(groups.train, Math.max(0, seats - move.length));
    const notNeeded = groups.move_now.length + groups.train.length - move.length - train.length - held.cap;
    const hireNeeded = Math.max(0, seats - move.length - train.length);
    const hireFeasible = Math.min(hireNeeded, hiresByDeadline);
    const shortfall = hireNeeded - hireFeasible;
    const filled = seats - shortfall;

    const vacated = {}; for (const x of move.concat(train)) vacated[x.job_id] = (vacated[x.job_id] || 0) + 1;
    const movedIds = new Set(move.concat(train).map(x => x.employee_id));
    const pools = {};
    for (const p of P.people.slice().sort((a, b) => a.employee_id < b.employee_id ? -1 : 1)) { if (p.in_seat || movedIds.has(p.employee_id)) continue; (pools[p.job_id] = pools[p.job_id] || []).push(p.employee_id); }
    const rank = (src, dst) => { const idx = (data.related_index[P.code[src]] || {})[P.code[dst]]; return (src !== dst && idx !== undefined && idx <= nearDepth) ? idx : null; };
    const srcs = Object.keys(pools).filter(j => data.jobs[j]).sort(), dsts = Object.keys(vacated).sort();
    const supply = {}; for (const j of srcs) supply[j] = Math.max(0, Math.min(pools[j].length, (cap[j] || 0) - (taken[j] || 0)));
    const nNodes = 2 + srcs.length + dsts.length;
    const edges = srcs.map((j, i) => [0, 1 + i, supply[j], 0]); const pairEdges = [];
    srcs.forEach((j, i) => dsts.forEach((d, k) => { const r = rank(j, d); if (r !== null && supply[j] > 0) { pairEdges.push([j, d, edges.length]); edges.push([1 + i, 1 + srcs.length + k, supply[j], r]); } }));
    dsts.forEach((d, k) => edges.push([1 + srcs.length + k, nNodes - 1, vacated[d], 0]));
    const flow = minCostMaxFlow(nNodes, edges);
    const given = {}; for (const [j, d, e] of pairEdges) if (flow[e]) given[j + '|' + d] = flow[e];
    const cursor = {}; for (const j of srcs) cursor[j] = 0;
    const chosenBy = {}; for (const d of dsts) chosenBy[d] = [];
    for (const j of srcs) for (const d of dsts) for (let q = 0; q < (given[j + '|' + d] || 0); q++) chosenBy[d].push([j, pools[j][cursor[j]++]]);
    const backfill = [];
    for (const jid of dsts.slice().sort((a, b) => vacated[b] - vacated[a] || (a < b ? -1 : 1))) {
      const n = vacated[jid];
      const cands = srcs.filter(j => rank(j, jid) !== null).reduce((t, j) => t + pools[j].length, 0);
      const room = srcs.filter(j => rank(j, jid) !== null).reduce((t, j) => t + supply[j], 0);
      const chosen = chosenBy[jid]; const byJob = {}; for (const [j] of chosen) byJob[j] = (byJob[j] || 0) + 1;
      backfill.push({ job_id: jid, title: data.jobs[jid].title, seats_left: n, candidates: cands, available: room, allocated: chosen.length, unfilled: n - chosen.length, ids: chosen.map(c => c[1]),
        from: Object.entries(byJob).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([k, v]) => ({ job_id: k, title: data.jobs[k].title, people: v })) });
    }
    const vacatedTotal = Object.values(vacated).reduce((a, b) => a + b, 0);
    const backfillAllocated = backfill.reduce((a, b) => a + b.allocated, 0);
    const backfillUnfilled = vacatedTotal - backfillAllocated;

    const trainWeeks = train.length ? Math.max(...train.map(x => x.weeks_exact)) : 0;
    const trainHours = r1(train.reduce((a, x) => a + x.hours, 0));
    const cost = { move: 0, train: Math.round(train.length * trainCost), hire: Math.round(hireFeasible * hireCost) };
    cost.total = cost.train + cost.hire; cost.filled_seats = filled;
    cost.per_filled_seat = filled ? Math.round(cost.total / filled) : 0;
    cost.same_outcome_all_hire = Math.round(filled * hireCost);
    cost.all_hire_for_comparison = Math.round(seats * hireCost);
    cost.backfill_internal = Math.round(backfillAllocated * backfillCost);
    cost.backfill_outside = Math.round(backfillUnfilled * hireCost);
    cost.backfill_optional = cost.backfill_internal + cost.backfill_outside;
    cost.total_with_backfill = cost.total + cost.backfill_optional;

    const srcJobs = {}; for (const b of backfill) for (const f of b.from) srcJobs[f.title] = (srcJobs[f.title] || 0) + f.people;
    const srcSorted = Object.entries(srcJobs).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
    let refill;
    if (vacatedTotal === 0) refill = 'Nobody moves under these settings, so no seat is vacated and nothing needs refilling.';
    else if (backfillAllocated === 0) refill = `${vacatedTotal} seats are vacated and nobody nearby is available to refill them.`;
    else refill = `${vacatedTotal} seats are vacated; ${backfillAllocated} can be refilled from nearby jobs within the same release cap, mostly ` + srcSorted.slice(0, 3).map(([t, n]) => `${t} (${n})`).join(', ') + (backfillUnfilled ? `; ${backfillUnfilled} stay empty unless hired outside.` : '.');
    const paceLine = paceAssumed ? `an assumed pace of ${pace} hires a month (the bank's past pace is ${paceHistory})` : `the bank's past pace of ${pace} hires a month`;
    const sentence = `Move ${move.length}, train ${train.length}, hire ${hireFeasible}` + (shortfall ? `, and ${shortfall} seats stay empty at the deadline` : '');
    return {
      settings: s, answer: { move: move.length, train: train.length, hire: hireFeasible, shortfall }, sentence,
      do_nothing: { hires_at_past_pace: hiresHistory, gap: doNothingGap, pace_history: paceHistory, pace_per_month: pace, pace_assumed: paceAssumed, hires_by_deadline: hiresByDeadline },
      groups: { in_seat: groups.in_seat.length, move_now: groups.move_now.length, train: groups.train.length, too_far: groups.too_far.length }, group_rows: groups,
      plan: { move, train }, release_cap: { pct: releaseCap * 100, per_job: cap, candidates_held_back: held.cap, unselected_demand_met: Math.max(0, notNeeded) },
      time: { longest_training_weeks: r1(trainWeeks), weeks_available: r1(weeksAvailable), avg_days_to_fill: data.pace.avg_days_to_fill, course_hours_total: trainHours },
      cost, backfill, backfill_summary: { vacated: vacatedTotal, allocated: backfillAllocated, unfilled: backfillUnfilled, jobs: Object.keys(vacated).length },
      narrative: { refill, pace: paceLine },
      flags: [
        { flag: 'licences', text: `${move.filter(x => Object.keys(x.licence_dates).length).length} movers hold licences on file; a person must confirm each is still valid and registered with the bank's broker-dealer.` },
        { flag: 'managers', text: Object.keys(vacated).length ? `${Object.keys(vacated).length} jobs lose people; each manager must agree to the timing.` : 'No job loses people under these settings.' },
        { flag: 'people', text: `${move.length + train.length} people are on the list; each must want the move. Nothing here is a decision about a person.` },
      ],
    };
  }

  function sensitivity(data, overrides, links) {
    const baseRun = decide(data, overrides, links); const base = baseRun.answer; const s = baseRun.settings;
    const nDwas = data.target.dwas.length; const out = [];
    for (const [key, delta] of [['near_depth', -2], ['near_depth', 2], ['ready_min', -1], ['ready_min', 1], ['release_cap_pct', -10], ['release_cap_pct', 10]]) {
      let v = (s[key] === undefined ? 25 : s[key]) + delta;
      const lo = BOUNDS[key][0], hi = key === 'ready_min' ? nDwas : BOUNDS[key][1];
      v = Math.max(lo, Math.min(hi, v));
      const o = Object.assign({}, overrides || {}); o[key] = v;
      const r = decide(data, o, links).answer;
      out.push({ setting: key, value: v, move: r.move, train: r.train, hire: r.hire, shortfall: r.shortfall, shift: Math.abs(r.move - base.move) + Math.abs(r.train - base.train) });
    }
    return out;
  }

  const MAX_PACE = BOUNDS.hires_per_month[1];
  function paceToFill(data, o) {
    const r = decide(data, o);
    if (r.answer.shortfall === 0) return r;
    const months = Math.trunc(r.settings.months); const need = r.answer.hire + r.answer.shortfall;
    let pace = Math.floor((100 * need + months - 1) / months) / 100; // exact integer ceiling: 11 hires in 5 months is 2.20
    if (pace > MAX_PACE) return { infeasible: { required_hires_per_month: pace, allowed_max: MAX_PACE, remaining_gap: decide(data, Object.assign({}, o, { hires_per_month: MAX_PACE })).answer.shortfall, settings: r.settings } };
    const o2 = Object.assign({}, o, { hires_per_month: pace });
    let r2 = decide(data, o2);
    while (r2.answer.shortfall > 0) { pace = Math.round((pace + 0.01) * 100) / 100; o2.hires_per_month = pace; r2 = decide(data, o2); }
    return r2;
  }
  const row = (name, why, r, bankCap) => {
    if (r.infeasible) { const i = r.infeasible; return { name, why, feasible: false, release_cap_pct: i.settings.release_cap_pct === undefined ? 25 : i.settings.release_cap_pct, required_hires_per_month: i.required_hires_per_month, allowed_max: i.allowed_max, remaining_gap: i.remaining_gap }; }
    const cap = r.settings.release_cap_pct === undefined ? 25 : r.settings.release_cap_pct;
    return { name, why, feasible: true, release_cap_pct: cap, policy_exception: bankCap !== undefined && cap !== bankCap, hires_per_month: r.do_nothing.pace_per_month,
      pace_assumed: r.do_nothing.pace_assumed, move: r.answer.move, train: r.answer.train, hire: r.answer.hire, shortfall: r.answer.shortfall,
      vacated: r.backfill_summary.vacated, backfill_unfilled: r.backfill_summary.unfilled, cost_total: r.cost.total, cost_with_backfill: r.cost.total_with_backfill,
      longest_training_weeks: r.time.longest_training_weeks };
  };

  function scenarios(data, overrides) {
    const bankCap = data.settings.release_cap_pct;
    const out = [row('Current settings', 'What the page shows now.', decide(data, overrides), bankCap)];
    const base = Object.assign({}, overrides || {}); delete base.hires_per_month; // alternatives start from the bank's past pace
    base.release_cap_pct = bankCap; // and the bank's own cap, whatever the page currently shows
    out.push(row('Balanced', "Keep the bank's release cap; plan the hiring rate that fills the seats training cannot.", paceToFill(data, base), bankCap));
    let best = null;
    for (let cap = 0; cap <= 100; cap += 5) {
      const r = paceToFill(data, Object.assign({}, base, { release_cap_pct: cap }));
      if (r.infeasible) continue;
      const key = [r.cost.total_with_backfill, r.backfill_summary.vacated, cap];
      const less = best === null || key[0] < best[0][0] || (key[0] === best[0][0] && (key[1] < best[0][1] || (key[1] === best[0][1] && key[2] < best[0][2])));
      if (less) best = [key, r];
    }
    const why = 'Tests the release cap from 0% to 100% in 5-point steps and prices the first round of replacements: internal at the allowance, the rest hired outside. Any cap other than the bank\'s is a policy exception.';
    out.push(row('Lowest first-round estimate', why, best ? best[1] : paceToFill(data, base), bankCap));
    out.push(row('Lowest disruption', 'Nobody moves; hire every seat at the planned rate that takes.', paceToFill(data, Object.assign({}, base, { release_cap_pct: 0 })), bankCap));
    return out;
  }

  root.HMT = { decide, sensitivity, scenarios, validate, prepare, BOUNDS };
  if (typeof module !== 'undefined') module.exports = root.HMT;
})(typeof window !== 'undefined' ? window : globalThis);
