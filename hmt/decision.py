"""The decision run. Plain code, no language model. The same rules are implemented in site/decide.js so the page
can rerun them when the HR lead changes a setting; tests/test_parity.py checks the two agree.

Rules (what the HR lead sets is in settings):
  near      a person is near when O*NET's related-occupations list for a job they hold or have held names the
            target occupation at index <= near_depth (index 1 is closest; O*NET lists 20 per occupation).
  ready     the count of the target occupation's work activities the person has shown in jobs held or courses
            finished (exact wording) is >= ready_min, and the required licences are on file.
  path      a person below ready_min gets the cheapest set of catalogue courses (fewest hours, then fewest
            courses) that lifts them to ready_min; nobody is assigned a course they do not need to qualify.
  groups    in seat | can move now (near, ready, licensed) | can move after training (near, and the path plus
            the licence fits before the deadline) | too far.
  plan      fill the seats in order: move now, then train (shortest time to ready first), then hire the rest at
            the hiring pace; what the pace cannot cover by the deadline is the shortfall.
  backfill  the seats movers and trainees leave, by job, and who nearby is allocated to refill each; a person
            refills at most one seat, and the release cap limits each source job in total (people it gives to the
            advisor plan count against it). Seats that cannot be refilled stay empty; they are separate from the
            advisor shortfall and are priced as outside hires in the optional total.
  scenarios three ways to close the gap, each a full rerun with different settings; management picks.
One active scenario feeds every output. The bank's historical pace is kept in pace_history and reported next
to any assumed pace.
"""
from __future__ import annotations
import math

BOUNDS = {
    "seats": (1, 5000), "months": (1, 120), "cost_external_hire_usd": (0, 10_000_000), "cost_training_per_person_usd": (0, 10_000_000),
    "cost_backfill_per_seat_usd": (0, 10_000_000), "licence_study_weeks": (0, 260), "near_depth": (1, 20), "ready_min": (0, 99),
    "release_cap_pct": (0, 100), "study_hours_per_week": (0.5, 80), "hires_per_month": (0, 1000),
}
INTEGER = {"seats", "months", "near_depth", "ready_min"}


def validate(settings: dict, n_dwas: int) -> list[str]:
    errors = []
    for k, (lo, hi) in BOUNDS.items():
        if k not in settings:
            continue
        v = settings[k]
        if v is None or (isinstance(v, float) and math.isnan(v)) or not isinstance(v, (int, float)) or isinstance(v, bool):
            errors.append(f"{k}: must be a number"); continue
        hi2 = n_dwas if k == "ready_min" else hi
        if v < lo or v > hi2:
            errors.append(f"{k}: must be between {lo} and {hi2}, got {v}")
        elif k in INTEGER and v != int(v):
            errors.append(f"{k}: must be a whole number, got {v}")
    return errors


def _num(x: float) -> str:
    """Print a number the way JavaScript does: no trailing .0."""
    return str(int(x)) if float(x) == int(x) else repr(float(x))


def _r0(x: float) -> int:
    """Whole-number display rounding shared with decide.js: halves round up (Python's round() rounds halves to even)."""
    return int(math.floor(x + 0.5))


def _r1(x: float) -> float:
    """The one display rounding rule, shared with decide.js: one decimal, halves round up."""
    return math.floor(x * 10 + 0.5) / 10


def _min_cost_max_flow(n_nodes: int, edges: list) -> list:
    """Deterministic min-cost maximum flow by successive shortest paths (Bellman-Ford, fixed edge order).
    edges: [u, v, capacity, cost]. Returns the flow on each edge in the same order. decide.js runs the same steps."""
    graph = [[] for _ in range(n_nodes)]
    arcs = []  # [to, cap, cost]; arc i and i^1 are a pair
    for u, v, cap, cost in edges:
        graph[u].append(len(arcs)); arcs.append([v, cap, cost])
        graph[v].append(len(arcs)); arcs.append([u, 0, -cost])
    source, sink = 0, n_nodes - 1
    while True:
        dist = [None] * n_nodes; prev = [None] * n_nodes; dist[source] = 0
        for _ in range(n_nodes):
            changed = False
            for u in range(n_nodes):
                if dist[u] is None:
                    continue
                for a in graph[u]:
                    to, cap, cost = arcs[a]
                    if cap > 0 and (dist[to] is None or dist[u] + cost < dist[to]):
                        dist[to] = dist[u] + cost; prev[to] = a; changed = True
            if not changed:
                break
        if dist[sink] is None:
            break
        push = None; v = sink
        while v != source:
            a = prev[v]; push = arcs[a][1] if push is None else min(push, arcs[a][1]); v = arcs[a ^ 1][0]
        v = sink
        while v != source:
            a = prev[v]; arcs[a][1] -= push; arcs[a ^ 1][1] += push; v = arcs[a ^ 1][0]
    return [arcs[2 * i + 1][1] for i in range(len(edges))]


def _best_path(missing_mask: int, needed: int, courses: list) -> tuple[list, float, int] | None:
    """Cheapest course set (hours, then count, then first in id order) covering >= needed of the missing activities.
    courses: list of (id, hours, mask) sorted by id. Returns (ids, hours, covered) or None when no set reaches needed."""
    if needed <= 0:
        return [], 0.0, 0
    n = len(courses); best = None
    for m in range(1, 1 << n):
        cover = 0; hours = 0.0; count = 0
        for i in range(n):
            if m >> i & 1:
                cover |= courses[i][2]; hours += courses[i][1]; count += 1
        c = bin(cover & missing_mask).count("1")
        if c >= needed and (best is None or hours < best[1] or (hours == best[1] and count < best[3])):
            best = (m, hours, c, count)
    if best is None:
        return None
    return [courses[i][0] for i in range(n) if best[0] >> i & 1], best[1], best[2]


def run(ctx: dict, overrides: dict | None = None) -> dict:
    s = dict(ctx["settings"]); s.update(overrides or {})
    target_dwa_ids = [d["id"] for d in ctx["target"]["dwas"]]
    errors = validate(s, len(target_dwa_ids))
    if errors:
        raise ValueError("; ".join(errors))
    seats, months = int(s["seats"]), int(s["months"])
    near_depth, ready_min = int(s["near_depth"]), int(s["ready_min"])
    study_hours_per_week = float(s.get("study_hours_per_week", 5))
    licence_weeks = float(s["licence_study_weeks"])
    weeks_available = months * 52 / 12
    hire_cost, train_cost = float(s["cost_external_hire_usd"]), float(s["cost_training_per_person_usd"])
    backfill_cost = float(s.get("cost_backfill_per_seat_usd", 0))
    release_cap = float(s.get("release_cap_pct", 25)) / 100.0
    pace_history = float(ctx["pace"]["hires_per_month"])
    pace = float(s.get("hires_per_month", pace_history))
    pace_assumed = abs(pace - pace_history) > 1e-9
    target_job = ctx["target"]["job_id"]

    bit = {d: i for i, d in enumerate(target_dwa_ids)}
    courses = sorted((cid, float(c["hours"]), sum(1 << bit[d] for d in set(c["teaches"]) if d in bit)) for cid, c in ctx["courses"].items())
    courses = [c for c in courses if c[2]]
    path_cache = {}

    groups = {"in_seat": [], "move_now": [], "train": [], "too_far": []}
    for p in ctx["people"]:
        if p["in_seat"]:
            groups["in_seat"].append({"employee_id": p["employee_id"]}); continue
        near = p["near_index"] is not None and p["near_index"] <= near_depth
        if not near:
            groups["too_far"].append({"employee_id": p["employee_id"], "job_id": p["job_id"], "why": "not near" if p["near_index"] is None else f"near index {p['near_index']} > {near_depth}"}); continue
        needed = max(0, ready_min - p["ready_exact"])
        if needed == 0 and p["licence_ok"]:
            groups["move_now"].append({"employee_id": p["employee_id"], "job_id": p["job_id"], "near_index": p["near_index"], "ready": p["ready_exact"], "licence_dates": p["licence_dates"]}); continue
        missing_mask = sum(1 << bit[d] for d in p["missing"] if d in bit)
        key = (missing_mask, needed)
        if key not in path_cache:
            path_cache[key] = _best_path(missing_mask, needed, courses)
        path = path_cache[key]
        if path is None:
            groups["too_far"].append({"employee_id": p["employee_id"], "job_id": p["job_id"], "why": "not ready even after the catalogue's courses"}); continue
        ids, hours, covered = path
        weeks = hours / study_hours_per_week + (0 if p["licence_ok"] else licence_weeks)  # exact; rounded only for display
        if weeks <= weeks_available + 1e-9:
            groups["train"].append({"employee_id": p["employee_id"], "job_id": p["job_id"], "near_index": p["near_index"], "ready": p["ready_exact"], "ready_after": p["ready_exact"] + covered,
                                    "courses": ids, "hours": _r1(hours), "weeks": _r1(weeks), "weeks_exact": weeks, "needs_licence": not p["licence_ok"]})
        else:
            groups["too_far"].append({"employee_id": p["employee_id"], "job_id": p["job_id"], "why": f"{_r0(weeks)} weeks to ready, deadline {_r0(weeks_available)}"})
    groups["train"].sort(key=lambda x: (x["weeks_exact"], x["employee_id"]))
    groups["move_now"].sort(key=lambda x: (x["near_index"], -x["ready"], x["employee_id"]))

    hires_by_deadline = int(math.floor(pace * months + 0.5))
    hires_history = int(math.floor(pace_history * months + 0.5))
    do_nothing_gap = max(0, seats - hires_history)
    cap = {jid: int(math.floor(j["headcount"] * release_cap + 1e-9)) for jid, j in ctx["jobs"].items()}
    taken = {}
    held = {"cap": 0}
    def take(rows, limit):
        out = []
        for x in rows:
            if len(out) >= limit:
                break
            if taken.get(x["job_id"], 0) < cap.get(x["job_id"], 0):
                taken[x["job_id"]] = taken.get(x["job_id"], 0) + 1; out.append(x)
            else:
                held["cap"] += 1  # wanted for the plan but its job has reached the release cap
        return out
    move = take(groups["move_now"], seats)
    train = take(groups["train"], max(0, seats - len(move)))
    not_needed = (len(groups["move_now"]) + len(groups["train"])) - (len(move) + len(train)) - held["cap"]
    hire_needed = max(0, seats - len(move) - len(train))
    hire_feasible = min(hire_needed, hires_by_deadline)
    shortfall = hire_needed - hire_feasible
    filled = seats - shortfall

    # backfill: a maximum matching of vacated seats to people in nearby jobs. The advisor plan is fixed first. A source
    # job can release headcount x cap in total, so its capacity is that minus what it already gave the advisor plan.
    # Among the largest matchings the one with the smallest total relatedness rank wins; ties break by job and employee id.
    vacated = {}
    for x in move + train:
        vacated[x["job_id"]] = vacated.get(x["job_id"], 0) + 1
    moved_ids = {x["employee_id"] for x in move + train}
    pools = {}
    for p in sorted(ctx["people"], key=lambda q: q["employee_id"]):
        if p["in_seat"] or p["employee_id"] in moved_ids:
            continue
        pools.setdefault(p["job_id"], []).append(p["employee_id"])
    related = ctx["related_index"]
    def rank(src, dst):
        idx = related.get(ctx["jobs"][src]["onet_code"], {}).get(ctx["jobs"][dst]["onet_code"])
        return idx if (src != dst and idx is not None and idx <= near_depth) else None
    srcs = sorted(j for j in pools if j in ctx["jobs"])
    dsts = sorted(vacated)
    supply = {j: max(0, min(len(pools[j]), cap.get(j, 0) - taken.get(j, 0))) for j in srcs}
    n_nodes = 2 + len(srcs) + len(dsts)
    edges = [[0, 1 + i, supply[j], 0] for i, j in enumerate(srcs)]
    pair_edges = []
    for i, j in enumerate(srcs):
        for k, d in enumerate(dsts):
            r = rank(j, d)
            if r is not None and supply[j] > 0:
                pair_edges.append((j, d, len(edges))); edges.append([1 + i, 1 + len(srcs) + k, supply[j], r])
    edges += [[1 + len(srcs) + k, n_nodes - 1, vacated[d], 0] for k, d in enumerate(dsts)]
    flow = _min_cost_max_flow(n_nodes, edges)
    given = {}
    for j, d, e in pair_edges:
        if flow[e]:
            given[(j, d)] = flow[e]
    cursor = {j: 0 for j in srcs}
    chosen_by = {d: [] for d in dsts}
    for j in srcs:
        for d in dsts:
            for _ in range(given.get((j, d), 0)):
                chosen_by[d].append((j, pools[j][cursor[j]])); cursor[j] += 1
    backfill = []
    for jid in sorted(dsts, key=lambda d: (-vacated[d], d)):
        n = vacated[jid]
        cands = sum(len(pools[j]) for j in srcs if rank(j, jid) is not None)
        room = sum(supply[j] for j in srcs if rank(j, jid) is not None)
        chosen = chosen_by[jid]
        by_job = {}
        for j, _ in chosen:
            by_job[j] = by_job.get(j, 0) + 1
        backfill.append({"job_id": jid, "title": ctx["jobs"][jid]["title"], "seats_left": n, "candidates": cands, "available": room,
                         "allocated": len(chosen), "unfilled": n - len(chosen), "ids": [e for _, e in chosen],
                         "from": [{"job_id": k, "title": ctx["jobs"][k]["title"], "people": v} for k, v in sorted(by_job.items(), key=lambda kv: (-kv[1], kv[0]))]})
    vacated_total = sum(vacated.values())
    backfill_allocated = sum(b["allocated"] for b in backfill)
    backfill_unfilled = vacated_total - backfill_allocated

    train_weeks = max([x["weeks_exact"] for x in train], default=0)
    train_hours = _r1(sum(x["hours"] for x in train))
    cost = {"move": 0, "train": _r0(len(train) * train_cost), "hire": _r0(hire_feasible * hire_cost)}
    cost["total"] = cost["train"] + cost["hire"]
    cost["filled_seats"] = filled
    cost["per_filled_seat"] = _r0(cost["total"] / filled) if filled else 0
    cost["same_outcome_all_hire"] = _r0(filled * hire_cost)
    cost["all_hire_for_comparison"] = _r0(seats * hire_cost)
    cost["backfill_internal"] = _r0(backfill_allocated * backfill_cost)
    cost["backfill_outside"] = _r0(backfill_unfilled * hire_cost)
    cost["backfill_optional"] = cost["backfill_internal"] + cost["backfill_outside"]
    cost["total_with_backfill"] = cost["total"] + cost["backfill_optional"]

    # narrative lines the page and the report print, so the words come from the same run as the numbers
    src_jobs = {}
    for b in backfill:
        for f in b["from"]:
            src_jobs[f["title"]] = src_jobs.get(f["title"], 0) + f["people"]
    src_sorted = sorted(src_jobs.items(), key=lambda kv: (-kv[1], kv[0]))
    if vacated_total == 0:
        refill = "Nobody moves under these settings, so no seat is vacated and nothing needs refilling."
    elif backfill_allocated == 0:
        refill = f"{vacated_total} seats are vacated and nobody nearby is available to refill them."
    else:
        refill = f"{vacated_total} seats are vacated; {backfill_allocated} can be refilled from nearby jobs within the same release cap, mostly " + ", ".join(f"{t} ({n})" for t, n in src_sorted[:3]) + (f"; {backfill_unfilled} stay empty unless hired outside." if backfill_unfilled else ".")
    pace_line = (f"an assumed pace of {_num(pace)} hires a month (the bank's past pace is {_num(pace_history)})" if pace_assumed else f"the bank's past pace of {_num(pace)} hires a month")
    sentence = f"Move {len(move)}, train {len(train)}, hire {hire_feasible}" + (f", and {shortfall} seats stay empty at the deadline" if shortfall else "")
    return {
        "settings": s, "answer": {"move": len(move), "train": len(train), "hire": hire_feasible, "shortfall": shortfall},
        "sentence": sentence,
        "do_nothing": {"hires_at_past_pace": hires_history, "gap": do_nothing_gap, "pace_history": pace_history, "pace_per_month": pace, "pace_assumed": pace_assumed, "hires_by_deadline": hires_by_deadline},
        "groups": {k: len(v) for k, v in groups.items()}, "group_rows": groups, "plan": {"move": move, "train": train},
        "release_cap": {"pct": release_cap * 100, "per_job": cap, "candidates_held_back": held["cap"], "unselected_demand_met": max(0, not_needed)},
        "time": {"longest_training_weeks": _r1(train_weeks), "weeks_available": _r1(weeks_available), "avg_days_to_fill": ctx["pace"]["avg_days_to_fill"], "course_hours_total": train_hours},
        "cost": cost, "backfill": backfill,
        "backfill_summary": {"vacated": vacated_total, "allocated": backfill_allocated, "unfilled": backfill_unfilled, "jobs": len(vacated)},
        "narrative": {"refill": refill, "pace": pace_line},
        "flags": [
            {"flag": "licences", "text": f"{sum(1 for x in move if x['licence_dates'])} movers hold licences on file; a person must confirm each is still valid and registered with the bank's broker-dealer."},
            {"flag": "managers", "text": f"{len(vacated)} jobs lose people; each manager must agree to the timing." if vacated else "No job loses people under these settings."},
            {"flag": "people", "text": f"{len(move) + len(train)} people are on the list; each must want the move. Nothing here is a decision about a person."},
        ],
    }


def sensitivity(ctx: dict, overrides: dict | None = None) -> list[dict]:
    """Rerun with each HR setting moved one step from the active scenario and report how far the answer shifts."""
    base_run = run(ctx, overrides); base = base_run["answer"]; s = base_run["settings"]
    n_dwas = len(ctx["target"]["dwas"]); out = []
    for key, delta in (("near_depth", -2), ("near_depth", 2), ("ready_min", -1), ("ready_min", 1), ("release_cap_pct", -10), ("release_cap_pct", 10)):
        v = s.get(key, 25) + delta
        lo, hi = BOUNDS[key]; hi = n_dwas if key == "ready_min" else hi
        v = max(lo, min(hi, v))
        o = dict(overrides or {}); o[key] = v
        r = run(ctx, o)["answer"]
        out.append({"setting": key, "value": v, "move": r["move"], "train": r["train"], "hire": r["hire"], "shortfall": r["shortfall"],
                    "shift": abs(r["move"] - base["move"]) + abs(r["train"] - base["train"])})
    return out


MAX_PACE = BOUNDS["hires_per_month"][1]


def _pace_to_fill(ctx: dict, o: dict) -> dict:
    """Rerun o; if seats stay empty, raise the planned hiring rate to ceil(seats still to hire / months) to two decimals.
    When that rate is above the allowed maximum the alternative is infeasible: returned as {"infeasible": ...} with the
    required rate, the maximum and the gap that remains at the maximum."""
    r = run(ctx, o)
    if r["answer"]["shortfall"] == 0:
        return r
    months = int(r["settings"]["months"]); need = r["answer"]["hire" ] + r["answer"]["shortfall"]
    pace = ((100 * need + months - 1) // months) / 100  # exact integer ceiling: 11 hires in 5 months is 2.20
    if pace > MAX_PACE:
        o2 = dict(o); o2["hires_per_month"] = MAX_PACE
        gap = run(ctx, o2)["answer"]["shortfall"]
        return {"infeasible": {"required_hires_per_month": pace, "allowed_max": MAX_PACE, "remaining_gap": gap, "settings": r["settings"]}}
    o2 = dict(o); o2["hires_per_month"] = pace
    r2 = run(ctx, o2)
    while r2["answer"]["shortfall"] > 0:
        pace = round(pace + 0.01, 2); o2["hires_per_month"] = pace; r2 = run(ctx, o2)
    return r2


def _row(name, why, r, bank_cap=None):
    if "infeasible" in r:
        i = r["infeasible"]
        return {"name": name, "why": why, "feasible": False, "release_cap_pct": i["settings"].get("release_cap_pct", 25), "required_hires_per_month": i["required_hires_per_month"],
                "allowed_max": i["allowed_max"], "remaining_gap": i["remaining_gap"]}
    cap = r["settings"].get("release_cap_pct", 25)
    return {"name": name, "why": why, "feasible": True, "release_cap_pct": cap, "policy_exception": bank_cap is not None and cap != bank_cap, "hires_per_month": r["do_nothing"]["pace_per_month"],
            "pace_assumed": r["do_nothing"]["pace_assumed"], "move": r["answer"]["move"], "train": r["answer"]["train"], "hire": r["answer"]["hire"], "shortfall": r["answer"]["shortfall"],
            "vacated": r["backfill_summary"]["vacated"], "backfill_unfilled": r["backfill_summary"]["unfilled"], "cost_total": r["cost"]["total"], "cost_with_backfill": r["cost"]["total_with_backfill"],
            "longest_training_weeks": r["time"]["longest_training_weeks"]}


def scenarios(ctx: dict, overrides: dict | None = None) -> list[dict]:
    """The active plan plus three ways to fill every seat. Each is a full rerun; management decides."""
    bank_cap = ctx["settings"].get("release_cap_pct", 25)
    current = run(ctx, overrides)
    out = [_row("Current settings", "What the page shows now.", current, bank_cap)]
    base = dict(overrides or {}); base.pop("hires_per_month", None)  # alternatives start from the bank's past pace
    base["release_cap_pct"] = bank_cap  # and the bank's own cap, whatever the page currently shows
    out.append(_row("Balanced", "Keep the bank's release cap; plan the hiring rate that fills the seats training cannot.", _pace_to_fill(ctx, base), bank_cap))
    best = None
    for cap in range(0, 101, 5):
        o = dict(base); o["release_cap_pct"] = cap
        r = _pace_to_fill(ctx, o)
        if "infeasible" in r:
            continue
        key = (r["cost"]["total_with_backfill"], r["backfill_summary"]["vacated"], cap)
        if best is None or key < best[0]:
            best = (key, r)
    why = "Tests the release cap from 0% to 100% in 5-point steps and prices the first round of replacements: internal at the allowance, the rest hired outside. Any cap other than the bank's is a policy exception."
    if best is None:
        o = dict(base); o["release_cap_pct"] = bank_cap
        out.append(_row("Lowest first-round estimate", why, _pace_to_fill(ctx, o), bank_cap))
    else:
        out.append(_row("Lowest first-round estimate", why, best[1], bank_cap))
    o = dict(base); o["release_cap_pct"] = 0
    out.append(_row("Lowest disruption", "Nobody moves; hire every seat at the planned rate that takes.", _pace_to_fill(ctx, o), bank_cap))
    return out
