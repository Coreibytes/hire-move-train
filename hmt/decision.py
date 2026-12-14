"""The decision run. Plain code, no language model. The same rules are implemented in site/app.js so the page
can rerun them when the HR lead changes a setting; tests/test_parity.py checks the two agree.

Rules (what the HR lead sets is in settings):
  near      a person is near when O*NET's related-occupations list for a job they hold or have held names the
            target occupation at index <= near_depth (index 1 is closest; O*NET lists 20 per occupation).
  ready     the count of the target occupation's work activities the person has shown in jobs held or courses
            finished (exact wording) is >= ready_min, and the required licences are on file.
  groups    in seat | can move now (near, ready, licensed) | can move after training (near, and the courses on
            the catalogue plus the licence would make them ready within the deadline) | too far.
  plan      fill the seats in order: move now, then train (shortest time to ready first), then hire the rest at
            the bank's past pace; what the pace cannot cover by the deadline is the shortfall.
  backfill  the seats movers and trainees leave, by job, and how many people nearby could refill each.
"""
from __future__ import annotations
import math


def run(ctx: dict, overrides: dict | None = None) -> dict:
    s = dict(ctx["settings"]); s.update(overrides or {})
    seats, months = int(s["seats"]), int(s["months"])
    near_depth, ready_min = int(s["near_depth"]), int(s["ready_min"])
    study_hours_per_week = float(s.get("study_hours_per_week", 5))
    licence_weeks = float(s["licence_study_weeks"])
    weeks_available = months * 52 / 12
    hire_cost, train_cost = float(s["cost_external_hire_usd"]), float(s["cost_training_per_person_usd"])
    release_cap = float(s.get("release_cap_pct", 25)) / 100.0
    pace = float(s.get("hires_per_month", ctx["pace"]["hires_per_month"]))
    target_job = ctx["target"]["job_id"]

    groups = {"in_seat": [], "move_now": [], "train": [], "too_far": []}
    for p in ctx["people"]:
        if p["in_seat"]:
            groups["in_seat"].append({"employee_id": p["employee_id"]}); continue
        near = p["near_index"] is not None and p["near_index"] <= near_depth
        if not near:
            groups["too_far"].append({"employee_id": p["employee_id"], "job_id": p["job_id"], "why": "not near" if p["near_index"] is None else f"near index {p['near_index']} > {near_depth}"}); continue
        if p["ready_exact"] >= ready_min and p["licence_ok"]:
            groups["move_now"].append({"employee_id": p["employee_id"], "job_id": p["job_id"], "near_index": p["near_index"], "ready": p["ready_exact"], "licence_dates": p["licence_dates"]}); continue
        weeks = p["course_hours_needed"] / study_hours_per_week + (0 if p["licence_ok"] else licence_weeks)
        if p["ready_after_courses"] >= ready_min and weeks <= weeks_available:
            groups["train"].append({"employee_id": p["employee_id"], "job_id": p["job_id"], "near_index": p["near_index"], "ready": p["ready_exact"], "ready_after": p["ready_after_courses"],
                                    "courses": p["courses_needed"], "weeks": round(weeks, 1), "needs_licence": not p["licence_ok"]})
        else:
            why = "not ready even after the catalogue's courses" if p["ready_after_courses"] < ready_min else f"{round(weeks)} weeks to ready, deadline {round(weeks_available)}"
            groups["too_far"].append({"employee_id": p["employee_id"], "job_id": p["job_id"], "why": why})
    groups["train"].sort(key=lambda x: (x["weeks"], x["employee_id"]))
    groups["move_now"].sort(key=lambda x: (x["near_index"], -x["ready"], x["employee_id"]))

    do_nothing_hires = int(math.floor(pace * months + 0.5))
    do_nothing_gap = max(0, seats - do_nothing_hires)
    # release cap: no more than release_cap of a job's headcount leaves it (the business must keep running)
    cap = {jid: int(j["headcount"] * release_cap) for jid, j in ctx["jobs"].items()}
    taken = {}
    def take(rows, limit):
        out = []
        for x in rows:
            if len(out) >= limit:
                break
            if taken.get(x["job_id"], 0) < cap.get(x["job_id"], 0):
                taken[x["job_id"]] = taken.get(x["job_id"], 0) + 1; out.append(x)
        return out
    move = take(groups["move_now"], seats)
    train = take(groups["train"], max(0, seats - len(move)))
    capped_out = (len(groups["move_now"]) + len(groups["train"])) - (len(move) + len(train))
    hire_needed = max(0, seats - len(move) - len(train))
    hire_feasible = min(hire_needed, do_nothing_hires)
    shortfall = hire_needed - hire_feasible
    vacated = {}
    for x in move + train:
        vacated[x["job_id"]] = vacated.get(x["job_id"], 0) + 1
    moved_ids = {x["employee_id"] for x in move + train}
    backfill = []
    for jid, n in sorted(vacated.items(), key=lambda kv: -kv[1]):
        vcode = ctx["jobs"][jid]["onet_code"]
        # people not moving whose current job's occupation lists the vacated occupation among its related occupations
        cands = {}
        for p in ctx["people"]:
            if p["employee_id"] in moved_ids or p["in_seat"] or p["job_id"] == jid:
                continue
            rel = ctx["related_index"].get(ctx["jobs"][p["job_id"]]["onet_code"], {})
            idx = rel.get(vcode)
            if idx is not None and idx <= near_depth:
                cands[p["job_id"]] = cands.get(p["job_id"], 0) + 1
        backfill.append({"job_id": jid, "title": ctx["jobs"][jid]["title"], "seats_left": n, "nearby_people": sum(cands.values()),
                         "from": [{"job_id": k, "title": ctx["jobs"][k]["title"], "people": v} for k, v in sorted(cands.items(), key=lambda kv: -kv[1])]})
    train_weeks = max([x["weeks"] for x in train], default=0)
    cost = {"move": 0, "train": round(len(train) * train_cost), "hire": round(hire_feasible * hire_cost)}
    cost["total"] = cost["train"] + cost["hire"]
    cost["all_hire_for_comparison"] = round(seats * hire_cost)
    return {
        "settings": s, "answer": {"move": len(move), "train": len(train), "hire": hire_feasible, "shortfall": shortfall},
        "sentence": f"Move {len(move)}, train {len(train)}, hire {hire_feasible}" + (f", and {shortfall} seats stay empty at the deadline" if shortfall else ""),
        "do_nothing": {"hires_at_past_pace": do_nothing_hires, "gap": do_nothing_gap, "pace_per_month": pace},
        "groups": {k: len(v) for k, v in groups.items()}, "group_rows": groups, "plan": {"move": move, "train": train},
        "release_cap": {"pct": release_cap * 100, "per_job": cap, "candidates_held_back": max(0, capped_out)},
        "time": {"longest_training_weeks": round(train_weeks, 1), "weeks_available": round(weeks_available, 1), "avg_days_to_fill": ctx["pace"]["avg_days_to_fill"]},
        "cost": cost, "backfill": backfill,
        "flags": [
            {"flag": "licences", "text": f"{sum(1 for x in move if x['licence_dates'])} movers hold licences on file; a person must confirm each is still valid and registered with the bank's broker-dealer."},
            {"flag": "managers", "text": f"{len(vacated)} jobs lose people; each manager must agree to the timing."},
            {"flag": "people", "text": f"{len(move) + len(train)} people are on the list; each must want the move. Nothing here is a decision about a person."},
        ],
    }


def sensitivity(ctx: dict) -> list[dict]:
    """Rerun with each HR setting moved one step and report how far the answer shifts."""
    base = run(ctx)["answer"]
    out = []
    s = ctx["settings"]
    for key, delta in (("near_depth", -2), ("near_depth", 2), ("ready_min", -1), ("ready_min", 1), ("release_cap_pct", -10), ("release_cap_pct", 10)):
        v = s.get(key, 25) + delta
        r = run(ctx, {key: v})["answer"]
        out.append({"setting": key, "value": v, "move": r["move"], "train": r["train"], "hire": r["hire"], "shortfall": r["shortfall"],
                    "shift": abs(r["move"] - base["move"]) + abs(r["train"] - base["train"])})
    return out
