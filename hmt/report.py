"""Write site/data.json: everything the answer page needs, with sources, so the page can rerun the decision in the
browser when a setting changes. Also writes the default run for the parity test and the README numbers."""
from __future__ import annotations
import json, os, sys
from . import context, decision, door_check, onet, link_impact
from .pipeline import DeliveryRejected

HERE = os.path.dirname(os.path.dirname(__file__))


def build_data(folder: str) -> dict:
    good = door_check.check_delivery(folder)  # validate the real input folder before any calculation
    if not good["passed"]:
        raise DeliveryRejected(good["findings"])
    ctx = context.build(folder)
    rel = onet.related()
    ctx["related_index"] = {c: {x["code"]: x["index"] for x in v} for c, v in rel.items()}
    run = decision.run(ctx)
    sens = decision.sensitivity(ctx)
    scen = decision.scenarios(ctx)
    sugg0 = json.load(open(os.path.join(folder, "job_link_suggestions.json"), encoding="utf-8"))["suggestions"]
    impact = link_impact.compute(folder, sugg0)
    top = max(impact, key=lambda r: r["max_people_moved"])
    zero = sum(1 for r in impact if r["max_people_moved"] == 0)
    bad = door_check.check_delivery(os.path.join(HERE, "data", "sample_bank_broken"))
    sugg = json.load(open(os.path.join(folder, "job_link_suggestions.json"), encoding="utf-8"))["suggestions"]
    score = json.load(open(os.path.join(HERE, "site", "score_test.json"), encoding="utf-8")) if os.path.exists(os.path.join(HERE, "site", "score_test.json")) else None
    job_codes = {j["onet_code"] for j in ctx["jobs"].values()}
    alt_codes = {c for sg in sugg0 for c in list(sg["reported_title_codes"]) + [t["code"] for t in sg["jobbert_top"]]}
    occ_all = onet.occupations(); occ_dwas_all = onet.occupation_dwas()
    universe = {c for c in (job_codes | alt_codes) if c in occ_all and c in occ_dwas_all}
    tset = {d["id"] for d in ctx["target"]["dwas"]}
    T = ctx["target"]["onet_code"]
    occ_table = {}
    for c in sorted(universe):
        near = 0 if c == T else next((x["index"] for x in rel.get(c, []) if x["code"] == T), None)
        occ_table[c] = {"title": occ_all[c]["title"], "dwas_t": sorted(set(occ_dwas_all[c]) & tset), "near_index": near}
    people = [{k: p[k] for k in ("employee_id", "job_id", "jobs_held", "course_shown", "licence_ok", "licence_dates")} for p in ctx["people"]]
    evidence = [
        {"step": "1. Door check", "detail": f"{len(good['files'])} TechWolf-format files, {sum(f['rows'] for f in good['files'].values())} rows, 0 findings. The broken copy of the same delivery stops with {len(bad['findings'])} findings.", "source": "developers.techwolf.ai data checklist and file specifications; hmt/door_check.py"},
        {"step": "2. Link jobs to occupations", "detail": f"{ctx['counts']['jobs']} bank jobs. Exact O*NET titles: 0. Reported-title matches: {sum(1 for s in sugg if s['reported_title_codes'])}. JobBERT-v2 first pick confirmed by the reviewer: {sum(1 for s in sugg if ctx['jobs'][s['job_id']]['onet_code'] == s['jobbert_top'][0]['code'])}. Every link was confirmed by a person.", "source": "O*NET 31.0 Occupation Data and Sample of Reported Titles; TechWolf/JobBERT-v2; data/sample_bank/job_links_reviewed.csv"},
        {"step": "3. What each job needs", "detail": f"The target occupation has {len(ctx['target']['dwas'])} work activities and {len(ctx['target']['tasks'])} tasks in O*NET. Each bank job gets the activities of its confirmed occupation.", "source": "O*NET 31.0 Tasks to DWAs, Task Statements, GWAs to IWAs to DWAs"},
        {"step": "4. What each person has shown", "detail": f"{ctx['counts']['history']} internal work history rows and {ctx['counts']['learning']} finished courses give each of {ctx['counts']['employees']} people a set of shown activities; {ctx['counts']['certs']} certificates give the licence facts.", "source": "TechWolf_Internal_Work_History, TechWolf_Learning_History, TechWolf_Certification, course_activity_tags.csv"},
        {"step": "5. Who is near", "detail": f"A person is near when O*NET's related list for a job they hold or held names {ctx['target']['onet_title']} at index <= {ctx['settings']['near_depth']}. Near: {run['groups']['move_now'] + run['groups']['train']} of {ctx['counts']['employees'] - run['groups']['in_seat']} people not already in the seat (before the deadline and release-cap checks).", "source": "O*NET 31.0 Related Occupations"},
        {"step": "6. The run", "detail": run["sentence"] + f". The bank's past pace is {ctx['pace']['hires_per_month']} hires a month from {ctx['pace']['filled_last_period']} filled requisitions over {ctx['pace']['months_span']} months, average {ctx['pace']['avg_days_to_fill']} days to fill. (The page rewrites this line from the active settings.)", "source": "bank_requisition_dates.csv; hmt/decision.py"},
        {"step": "7. Market", "detail": "Pay and the ten-year outlook attach to each job through its occupation code.", "source": "BLS Occupational Outlook Handbook, May 2025 pay, 2025-35 projections, retrieved 2026-12-14"},
    ]
    return {
        "label": "Unofficial practice model. Not affiliated with TechWolf. Sample bank, invented people as IDs, public data.",
        "bank": ctx["bank"], "built": ctx["built"], "settings": ctx["settings"], "sources": ctx["sources"], "counts": ctx["counts"], "pace": ctx["pace"],
        "target": ctx["target"], "jobs": ctx["jobs"], "courses": ctx["courses"], "people": people,
        "related_index": {c: {k: v for k, v in ctx["related_index"].get(c, {}).items() if k in universe} for c in universe},
        "occ_table": occ_table,
        "python_run": {"answer": run["answer"], "sentence": run["sentence"], "do_nothing": run["do_nothing"], "groups": run["groups"], "cost": run["cost"], "time": run["time"], "backfill_summary": run["backfill_summary"], "narrative": run["narrative"]},
        "sensitivity": sens, "scenarios": scen, "link_impact": impact, "door_check": {"good": good, "broken": {"passed": bad["passed"], "findings": bad["findings"]}},
        "link_suggestions": sugg, "score_test": score, "evidence": evidence,
        "cannot_tell": [
            "It assumes a person did every activity of each job they held and finished every course they were marked as finishing. Real work data (tickets, projects, notes) would replace that assumption; that is what TechWolf's product infers from.",
            f"Activities come from a public list tied to standard occupations, not from the bank's own skills. The link-impact table shows what that costs: the reviewer's choice for '{top['title']}' decides the plan for up to {top['max_people_moved']} people, while {zero} of {len(impact)} jobs can take any of their alternative links with no change at all.",
            "Licences on file may have lapsed or not be registered with the bank's broker-dealer; the run flags them, it does not verify them.",
            "The past hiring pace is from 24 months of requisitions; a bigger recruiting budget changes it, and the page lets you type an assumed pace, which every output then labels as assumed.",
            "The training path is the cheapest set of catalogue courses that reaches the ready threshold, by hours. The catalogue has no prerequisites; a real one would, and the path would have to respect them. Nobody is assigned a course beyond the threshold, so the hours are a floor, not a development plan.",
            "The optional backfill cost is a flat per-seat allowance typed by the HR lead. It is not a cascade: the people who refill a vacated seat leave their own seat, and the run does not chase that second ring.",
            "Nothing here is a decision about a person. The run produces a shortlist for managers and the people themselves to answer. A tool that ranks employees for a move can fall under New York City Local Law 144 (bias audit and notice for automated employment decision tools); that is a question for the bank's lawyers before any use.",
        ],
    }


if __name__ == "__main__":
    folder = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "data", "sample_bank")
    try:
        data = build_data(folder)
    except DeliveryRejected as e:
        print(f"REJECTED: {folder} failed the door check. Nothing was calculated and no output was written.", file=sys.stderr)
        for f in e.findings:
            print(f"  {f['file']} row {f['row'] if f['row'] is not None else '-'} [{f['rule']}] {f['message']} -> {f['action']}", file=sys.stderr)
        sys.exit(1)
    out = os.path.join(HERE, "site", "data.json")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    tmp = out + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=0)
    os.replace(tmp, out)  # outputs appear only after a full successful build
    print(data["python_run"]["sentence"], "| people", len(data["people"]), "| bytes", os.path.getsize(out))
