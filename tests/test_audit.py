"""An independent recomputation. This file reads the raw delivery files and O*NET and re-derives the answer
from the written rules, with its own code (no hmt.context, no hmt.decision), then compares. If the two disagree,
one of them is wrong."""
import csv, glob, itertools, json, math, os, sys
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, HERE)
from hmt import context, decision, onet, link

FOLDER = os.path.join(HERE, "data", "sample_bank")


def _rows(prefix):
    with open(glob.glob(os.path.join(FOLDER, prefix + "*.csv"))[0], encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def independent(over=None):
    cfg = json.load(open(os.path.join(FOLDER, "bank_settings.json"), encoding="utf-8")); cfg.update(over or {})
    links = link.load_reviewed(os.path.join(FOLDER, "job_links_reviewed.csv"))
    dwas = onet.occupation_dwas(); rel = onet.related()
    tjob = cfg["target_job_id"]; T = links[tjob]["onet_code"]; tset = set(dwas[T])
    code = {j: r["onet_code"] for j, r in links.items()}
    near_of = {j: (0 if c == T else next((x["index"] for x in rel[c] if x["code"] == T), None)) for j, c in code.items()}
    emps = _rows("TechWolf_Employee_Information_"); hist = _rows("TechWolf_Internal_Work_History_")
    learn = _rows("TechWolf_Learning_History_"); certs = _rows("TechWolf_Certification_")
    tags = _rows("course_activity_tags"); cinfo = _rows("TechWolf_Course_Information_")
    hours = {c["course_id"]: float(c["course_duration"].rstrip("h")) for c in cinfo}
    teach = {}
    for t in tags:
        if t["dwa_id"] in tset:
            teach.setdefault(t["course_id"], set()).add(t["dwa_id"])
    held, done, lic = {}, {}, {}
    for h in hist: held.setdefault(h["employee_id"], set()).add(h["job_id"])
    for l in learn: done.setdefault(l["employee_id"], set()).add(l["course_id"])
    for c in certs: lic.setdefault(c["employee_id"], set()).add(c["certification_name"])
    headcount = {}
    for e in emps: headcount[e["assigned_position"]] = headcount.get(e["assigned_position"], 0) + 1
    seats, months, depth, rmin = cfg["seats"], cfg["months"], cfg["near_depth"], cfg["ready_min"]
    wk_avail = months * 52 / 12
    cap = {j: int(n * cfg["release_cap_pct"] / 100) for j, n in headcount.items()}
    for j in code: cap.setdefault(j, 0)
    move_now, train, info = [], [], {}
    course_ids = sorted(teach)
    for e in emps:
        eid, cur = e["employee_id"], e["assigned_position"]
        if cur == tjob: continue
        jobs = held.get(eid, set()) | {cur}
        shown = set()
        for j in jobs: shown |= set(dwas.get(code[j], {})) & tset
        for c in done.get(eid, set()): shown |= teach.get(c, set())
        nears = [near_of[j] for j in jobs if near_of[j] is not None]
        if not nears or min(nears) > depth: continue
        has_lic = all(n in lic.get(eid, set()) for n in cfg["licence_required"])
        info[eid] = (cur, min(nears), len(shown))
        need = max(0, rmin - len(shown))
        if need == 0 and has_lic:
            move_now.append((min(nears), -len(shown), eid, cur)); continue
        missing = tset - shown
        best = None
        if need == 0:
            best = (0.0, 0)
        else:
            for k in range(1, len(course_ids) + 1):
                for combo in itertools.combinations(course_ids, k):
                    cover = set().union(*[teach[c] for c in combo]) & missing
                    if len(cover) >= need:
                        h = sum(hours[c] for c in combo)
                        if best is None or h < best[0] - 1e-9 or (abs(h - best[0]) < 1e-9 and k < best[1]): best = (h, k)
        if best is None: continue
        wk = best[0] / cfg["study_hours_per_week"] + (0 if has_lic else cfg["licence_study_weeks"])
        if wk <= wk_avail: train.append((round(wk, 1), eid, cur, best[0]))
    move_now.sort(); train.sort()
    taken = {}
    def take(rows, limit, jobpos):
        out = []
        for r in rows:
            if len(out) >= limit: break
            j = r[jobpos]
            if taken.get(j, 0) < cap[j]: taken[j] = taken.get(j, 0) + 1; out.append(r)
        return out
    mv = take(move_now, seats, 3); tr = take(train, max(0, seats - len(mv)), 2)
    pace = 29 / 24; pace = round(pace, 2)
    hires = math.floor(pace * months + 0.5)
    need_h = seats - len(mv) - len(tr); hire = min(need_h, hires); short = need_h - hire
    vac = {}
    for r in mv: vac[r[3]] = vac.get(r[3], 0) + 1
    for r in tr: vac[r[2]] = vac.get(r[2], 0) + 1
    moved = {r[2] for r in mv} | {r[1] for r in tr}
    used, alloc = set(), 0
    for j, n in sorted(vac.items(), key=lambda kv: (-kv[1], kv[0])):
        cands = []
        for e in emps:
            eid, cur = e["employee_id"], e["assigned_position"]
            if eid in moved or cur == tjob or cur == j: continue
            idx = next((x["index"] for x in rel[code[cur]] if x["code"] == code[j]), None)
            if idx is not None and idx <= depth: cands.append((idx, eid, cur))
        got = 0
        for idx, eid, cur in sorted(cands):
            if got >= n: break
            if eid in used or taken.get(cur, 0) >= cap[cur]: continue
            taken[cur] = taken.get(cur, 0) + 1; used.add(eid); got += 1
        alloc += got
    return {"move": len(mv), "train": len(tr), "hire": hire, "short": short, "vacated": sum(vac.values()), "allocated": alloc,
            "course_hours": round(sum(r[3] for r in tr), 1), "longest": max([r[0] for r in tr], default=0)}


def _compare(over):
    ctx = context.build(FOLDER); ctx["related_index"] = {c: {x["code"]: x["index"] for x in v} for c, v in onet.related().items()}
    r = decision.run(ctx, over); i = independent(over)
    assert (r["answer"]["move"], r["answer"]["train"], r["answer"]["hire"], r["answer"]["shortfall"]) == (i["move"], i["train"], i["hire"], i["short"]), over
    assert r["backfill_summary"]["vacated"] == i["vacated"] and r["backfill_summary"]["allocated"] == i["allocated"], over
    assert abs(r["time"]["course_hours_total"] - i["course_hours"]) < 0.11 and abs(r["time"]["longest_training_weeks"] - i["longest"]) < 0.11, over


def test_independent_recomputation_matches_at_the_bank_settings():
    _compare({})


def test_independent_recomputation_matches_under_other_settings():
    for over in ({"release_cap_pct": 40}, {"near_depth": 6, "ready_min": 9}, {"release_cap_pct": 10, "ready_min": 6}, {"months": 6, "licence_study_weeks": 20}, {"seats": 60, "release_cap_pct": 60}):
        _compare(over)
