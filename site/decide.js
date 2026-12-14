// The decision run, ported from hmt/decision.py. Pure function: decide(data, settings) -> result.
// tests/test_parity.py runs this under node and compares with the Python run for several settings.
(function (root) {
  function decide(data, overrides) {
    const s = Object.assign({}, data.settings, overrides || {});
    const seats = parseInt(s.seats), months = parseInt(s.months);
    const nearDepth = parseInt(s.near_depth), readyMin = parseInt(s.ready_min);
    const studyHpw = parseFloat(s.study_hours_per_week || 5);
    const licenceWeeks = parseFloat(s.licence_study_weeks);
    const weeksAvailable = months * 52 / 12;
    const hireCost = parseFloat(s.cost_external_hire_usd), trainCost = parseFloat(s.cost_training_per_person_usd);
    const releaseCap = parseFloat(s.release_cap_pct === undefined ? 25 : s.release_cap_pct) / 100;
    const pace = parseFloat(s.hires_per_month === undefined ? data.pace.hires_per_month : s.hires_per_month);
    const groups = { in_seat: [], move_now: [], train: [], too_far: [] };
    for (const p of data.people) {
      if (p.in_seat) { groups.in_seat.push({ employee_id: p.employee_id }); continue; }
      const near = p.near_index !== null && p.near_index <= nearDepth;
      if (!near) { groups.too_far.push({ employee_id: p.employee_id, job_id: p.job_id, why: p.near_index === null ? 'not near' : `near index ${p.near_index} > ${nearDepth}` }); continue; }
      if (p.ready_exact >= readyMin && p.licence_ok) { groups.move_now.push({ employee_id: p.employee_id, job_id: p.job_id, near_index: p.near_index, ready: p.ready_exact, licence_dates: p.licence_dates }); continue; }
      const weeks = p.course_hours_needed / studyHpw + (p.licence_ok ? 0 : licenceWeeks);
      if (p.ready_after_courses >= readyMin && weeks <= weeksAvailable) {
        groups.train.push({ employee_id: p.employee_id, job_id: p.job_id, near_index: p.near_index, ready: p.ready_exact, ready_after: p.ready_after_courses, courses: p.courses_needed, weeks: Math.round(weeks * 10) / 10, needs_licence: !p.licence_ok });
      } else {
        groups.too_far.push({ employee_id: p.employee_id, job_id: p.job_id, why: p.ready_after_courses < readyMin ? "not ready even after the catalogue's courses" : `${Math.round(weeks)} weeks to ready, deadline ${Math.round(weeksAvailable)}` });
      }
    }
    groups.train.sort((a, b) => a.weeks - b.weeks || (a.employee_id < b.employee_id ? -1 : 1));
    groups.move_now.sort((a, b) => a.near_index - b.near_index || b.ready - a.ready || (a.employee_id < b.employee_id ? -1 : 1));
    const doNothingHires = Math.floor(pace * months + 0.5);
    const doNothingGap = Math.max(0, seats - doNothingHires);
    const cap = {}; for (const [jid, j] of Object.entries(data.jobs)) cap[jid] = Math.floor(j.headcount * releaseCap);
    const taken = {};
    const take = (rows, limit) => { const out = []; for (const x of rows) { if (out.length >= limit) break; if ((taken[x.job_id] || 0) < (cap[x.job_id] || 0)) { taken[x.job_id] = (taken[x.job_id] || 0) + 1; out.push(x); } } return out; };
    const move = take(groups.move_now, seats);
    const train = take(groups.train, Math.max(0, seats - move.length));
    const cappedOut = groups.move_now.length + groups.train.length - move.length - train.length;
    const hireNeeded = Math.max(0, seats - move.length - train.length);
    const hireFeasible = Math.min(hireNeeded, doNothingHires);
    const shortfall = hireNeeded - hireFeasible;
    const vacated = {}; for (const x of move.concat(train)) vacated[x.job_id] = (vacated[x.job_id] || 0) + 1;
    const movedIds = new Set(move.concat(train).map(x => x.employee_id));
    const backfill = [];
    for (const [jid, n] of Object.entries(vacated).sort((a, b) => b[1] - a[1])) {
      const vcode = data.jobs[jid].onet_code; const cands = {};
      for (const p of data.people) {
        if (movedIds.has(p.employee_id) || p.in_seat || p.job_id === jid) continue;
        const idx = (data.related_index[data.jobs[p.job_id].onet_code] || {})[vcode];
        if (idx !== undefined && idx <= nearDepth) cands[p.job_id] = (cands[p.job_id] || 0) + 1;
      }
      backfill.push({ job_id: jid, title: data.jobs[jid].title, seats_left: n, nearby_people: Object.values(cands).reduce((a, b) => a + b, 0), from: Object.entries(cands).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ job_id: k, title: data.jobs[k].title, people: v })) });
    }
    const trainWeeks = train.length ? Math.max(...train.map(x => x.weeks)) : 0;
    const cost = { move: 0, train: Math.round(train.length * trainCost), hire: Math.round(hireFeasible * hireCost) };
    cost.total = cost.train + cost.hire; cost.all_hire_for_comparison = Math.round(seats * hireCost);
    const sentence = `Move ${move.length}, train ${train.length}, hire ${hireFeasible}` + (shortfall ? `, and ${shortfall} seats stay empty at the deadline` : '');
    return {
      settings: s, answer: { move: move.length, train: train.length, hire: hireFeasible, shortfall }, sentence,
      do_nothing: { hires_at_past_pace: doNothingHires, gap: doNothingGap, pace_per_month: pace },
      groups: { in_seat: groups.in_seat.length, move_now: groups.move_now.length, train: groups.train.length, too_far: groups.too_far.length }, group_rows: groups,
      plan: { move, train }, release_cap: { pct: releaseCap * 100, per_job: cap, candidates_held_back: Math.max(0, cappedOut) },
      time: { longest_training_weeks: Math.round(trainWeeks * 10) / 10, weeks_available: Math.round(weeksAvailable * 10) / 10, avg_days_to_fill: data.pace.avg_days_to_fill },
      cost, backfill,
      flags: [
        { flag: 'licences', text: `${move.filter(x => Object.keys(x.licence_dates).length).length} movers hold licences on file; a person must confirm each is still valid and registered with the bank's broker-dealer.` },
        { flag: 'managers', text: `${Object.keys(vacated).length} jobs lose people; each manager must agree to the timing.` },
        { flag: 'people', text: `${move.length + train.length} people are on the list; each must want the move. Nothing here is a decision about a person.` },
      ],
    };
  }
  function sensitivity(data) {
    const base = decide(data).answer; const out = []; const s = data.settings;
    for (const [key, delta] of [['near_depth', -2], ['near_depth', 2], ['ready_min', -1], ['ready_min', 1], ['release_cap_pct', -10], ['release_cap_pct', 10]]) {
      const v = (s[key] === undefined ? 25 : s[key]) + delta; const r = decide(data, { [key]: v }).answer;
      out.push({ setting: key, value: v, move: r.move, train: r.train, hire: r.hire, shortfall: r.shortfall, shift: Math.abs(r.move - base.move) + Math.abs(r.train - base.train) });
    }
    return out;
  }
  root.HMT = { decide, sensitivity };
  if (typeof module !== 'undefined') module.exports = root.HMT;
})(typeof window !== 'undefined' ? window : globalThis);
