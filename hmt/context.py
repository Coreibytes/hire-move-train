"""Build the context tables for one delivery: jobs linked to occupations, the activities each job needs, what each
person has shown, how near each person is to the target seat, and the market facts. Every fact carries its source.
"""
from __future__ import annotations
import csv, glob, json, os, collections, datetime as dt
from . import onet, link, door_check

HERE = os.path.dirname(os.path.dirname(__file__))


def _read(folder, prefix):
    kind = prefix.rstrip("_")
    if kind.startswith("TechWolf_"):
        path = door_check.manifest(folder).get(kind)
        if path is None:
            raise FileNotFoundError(f"{kind}: no single file in {folder}; run the door check first")
    else:
        path = os.path.join(folder, prefix + ".csv") if os.path.exists(os.path.join(folder, prefix + ".csv")) else (glob.glob(os.path.join(folder, prefix + "*.csv")) or [None])[0]
        if path is None:
            raise FileNotFoundError(f"{prefix}: missing in {folder}")
    with open(path, encoding="utf-8", newline="") as f:
        return os.path.basename(path), list(csv.DictReader(f))


def build(folder: str, link_overrides: dict | None = None) -> dict:
    occ = onet.occupations(); related = onet.related(); dwa = onet.dwa_names(); occ_dwas = onet.occupation_dwas(); tasks = onet.tasks()
    settings = json.load(open(os.path.join(folder, "bank_settings.json"), encoding="utf-8"))
    links = link.load_reviewed(os.path.join(folder, "job_links_reviewed.csv"))
    for jid, code in (link_overrides or {}).items():
        links[jid] = dict(links[jid], onet_code=code, note="what-if link")
    jobs_file, jobs = _read(folder, "TechWolf_Job_Information_")
    emp_file, employees = _read(folder, "TechWolf_Employee_Information_")
    hist_file, history = _read(folder, "TechWolf_Internal_Work_History_")
    course_file, courses = _read(folder, "TechWolf_Course_Information_")
    learn_file, learning = _read(folder, "TechWolf_Learning_History_")
    cert_file, certs = _read(folder, "TechWolf_Certification_")
    _, req_dates = _read(folder, "bank_requisition_dates")
    _, tags = _read(folder, "course_activity_tags")
    market = {r["onet_code"]: r for r in csv.DictReader(open(os.path.join(HERE, "data", "bls", "ooh_outlook.csv"), encoding="utf-8", newline=""))}

    target_job = settings["target_job_id"]
    T = links[target_job]["onet_code"]
    target_dwas = sorted(occ_dwas[T])
    target_iwas = {d: dwa[d]["iwa"] for d in target_dwas}

    # jobs table
    job_rows = {}
    for j in jobs:
        code = links[j["job_id"]]["onet_code"]
        rel = related.get(code, [])
        near_index = 0 if code == T else next((x["index"] for x in rel if x["code"] == T), None)
        job_rows[j["job_id"]] = {
            "job_id": j["job_id"], "title": j["job_title"], "family": j["job_hierarchy_level_2"], "onet_code": code, "onet_title": occ[code]["title"],
            "description": (j.get("job_description") or "").strip(), "link_note": links[j["job_id"]]["note"], "dwas": sorted(occ_dwas.get(code, {})), "n_dwas": len(occ_dwas.get(code, {})),
            "dwa_overlap_exact": len(set(occ_dwas.get(code, {})) & set(target_dwas)),
            "dwa_overlap_group": len({iwa for d, iwa in target_iwas.items() if iwa in {dwa[x]["iwa"] for x in occ_dwas.get(code, {})}}),
            "near_index": near_index, "near_tier": next((x["tier"] for x in rel if x["code"] == T), None),
            "n_tasks": len(tasks.get(code, [])), "market": market.get(code),
            "headcount": 0,
        }
    for e in employees:
        job_rows[e["assigned_position"]]["headcount"] += 1

    # courses and what they teach
    course_dwas = collections.defaultdict(list)
    for t in tags:
        course_dwas[t["course_id"]].append(t["dwa_id"])
    course_hours = {c["course_id"]: float(c["course_duration"].rstrip("h")) for c in courses}
    course_title = {c["course_id"]: c["course_title"] for c in courses}
    # cheapest course per target DWA
    best_course = {}
    for cid, ds in course_dwas.items():
        for d in ds:
            if d in target_iwas and (d not in best_course or course_hours[cid] < course_hours[best_course[d]]):
                best_course[d] = cid

    held = collections.defaultdict(list)
    for h in history:
        held[h["employee_id"]].append(h)
    done = collections.defaultdict(list)
    for l in learning:
        done[l["employee_id"]].append(l)
    has_cert = collections.defaultdict(dict)
    for c in certs:
        has_cert[c["employee_id"]][c["certification_name"]] = c

    people = []
    for e in employees:
        eid = e["employee_id"]; cur = e["assigned_position"]
        jobs_held = sorted({h["job_id"] for h in held[eid]} | {cur})
        codes_held = {job_rows[j]["onet_code"] for j in jobs_held}
        shown = set()
        course_shown = set()
        shown_from = {}
        for j in jobs_held:
            for d in job_rows[j]["dwas"]:
                if d in target_iwas:
                    shown.add(d); shown_from.setdefault(d, f"job {j}")
        for l in done[eid]:
            for d in course_dwas.get(l["course_id"], []):
                if d in target_iwas:
                    shown.add(d); course_shown.add(d); shown_from.setdefault(d, f"course {l['course_id']}")
        shown_iwas = set()
        for j in jobs_held:
            shown_iwas |= {dwa[d]["iwa"] for d in job_rows[j]["dwas"]}
        for l in done[eid]:
            shown_iwas |= {dwa[d]["iwa"] for d in course_dwas.get(l["course_id"], [])}
        near_candidates = [job_rows[j]["near_index"] for j in jobs_held if job_rows[j]["near_index"] is not None]
        near_index = min(near_candidates) if near_candidates else None
        missing = [d for d in target_dwas if d not in shown]
        trainable = [d for d in missing if d in best_course]
        courses_needed = sorted({best_course[d] for d in trainable})
        licence = {c: (c in has_cert[eid]) for c in settings["licence_required"]}
        people.append({
            "employee_id": eid, "job_id": cur, "jobs_held": jobs_held, "in_seat": job_rows[cur]["onet_code"] == T and cur == target_job,
            "near_index": near_index, "ready_exact": len(shown), "ready_group": len({target_iwas[d] for d in target_dwas if target_iwas[d] in shown_iwas}),
            "shown": sorted(shown), "course_shown": sorted(course_shown), "shown_from": shown_from, "missing": missing,
            "ready_after_courses": len(shown) + len(trainable), "courses_needed": courses_needed,
            "course_hours_needed": round(sum(course_hours[c] for c in courses_needed), 1),
            "licence": licence, "licence_ok": all(licence.values()),
            "licence_dates": {c: has_cert[eid][c]["timestamp"] for c in settings["licence_required"] if c in has_cert[eid]},
        })

    # hiring pace for the target job from the bank's own requisition dates
    filled = [r for r in req_dates if r["job_id"] == target_job and r["filled"]]
    opened = [r for r in req_dates if r["job_id"] == target_job]
    first = min(dt.date.fromisoformat(r["opened"]) for r in opened); last = dt.date(2026, 12, 1)
    months_span = max(1, round((last - first).days / 30.4))
    ttf = [(dt.date.fromisoformat(r["filled"]) - dt.date.fromisoformat(r["opened"])).days for r in filled]
    pace = {"filled_last_period": len(filled), "months_span": months_span, "hires_per_month": round(len(filled) / months_span, 2),
            "avg_days_to_fill": round(sum(ttf) / len(ttf)) if ttf else None, "open_now": len(opened) - len(filled)}

    return {
        "built": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"), "bank": settings["bank"], "settings": settings,
        "sources": {"onet": onet.ONET_VERSION, "jobbert": link.MODEL, "bls": "BLS Occupational Outlook Handbook, retrieved 2026-12-14",
                    "files": {"jobs": jobs_file, "employees": emp_file, "history": hist_file, "courses": course_file, "learning": learn_file, "certs": cert_file}},
        "target": {"job_id": target_job, "title": job_rows[target_job]["title"], "onet_code": T, "onet_title": occ[T]["title"],
                   "dwas": [{"id": d, "name": dwa[d]["name"], "iwa": dwa[d]["iwa"]} for d in target_dwas],
                   "related": [{"code": x["code"], "title": occ[x["code"]]["title"], "tier": x["tier"], "index": x["index"]} for x in related[T]],
                   "tasks": [t["task"] for t in tasks[T]]},
        "jobs": job_rows, "courses": {c: {"title": course_title[c], "hours": course_hours[c], "teaches": course_dwas.get(c, [])} for c in course_hours},
        "people": people, "pace": pace,
        "counts": {"jobs": len(jobs), "employees": len(employees), "history": len(history), "courses": len(courses), "learning": len(learning), "certs": len(certs), "requisitions": len(req_dates)},
    }


if __name__ == "__main__":
    import sys
    ctx = build(sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "data", "sample_bank"))
    print(json.dumps({k: ctx[k] for k in ("target", "pace", "counts")}, indent=1)[:3000])
    import collections as C
    print(C.Counter((p["job_id"], p["near_index"]) for p in ctx["people"] if p["near_index"] is not None))
