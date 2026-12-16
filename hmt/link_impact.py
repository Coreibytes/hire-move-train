"""How much does each job-to-occupation link matter? For every job, rerun the whole decision with each
alternative link (a reported O*NET title or one of JobBERT-v2's top three that the reviewer did not pick)
and count what changes. Shown on the page next to the reviewer's choice, so the HR lead can see which links
deserve a second look and which do not."""
from __future__ import annotations
import time
from . import context, decision, onet


def _plan_ids(r):
    return {x["employee_id"] for x in r["plan"]["move"] + r["plan"]["train"]}


def compute(folder: str, suggestions: list[dict]) -> list[dict]:
    rel = onet.related(); related_index = {c: {x["code"]: x["index"] for x in v} for c, v in rel.items()}
    occ = onet.occupations(); has_dwas = onet.occupation_dwas()
    base_ctx = context.build(folder); base_ctx["related_index"] = related_index
    base = decision.run(base_ctx); base_ids = _plan_ids(base)
    rows = []
    for sg in suggestions:
        jid = sg["job_id"]
        if jid == base_ctx["target"]["job_id"]:
            continue  # the target seat defines the question; its link is not a what-if
        chosen = base_ctx["jobs"][jid]["onet_code"]
        alts = []
        for c in list(sg["reported_title_codes"]) + [t["code"] for t in sg["jobbert_top"]]:
            if c != chosen and c in occ and c in has_dwas and c not in alts:
                alts.append(c)
        out = []
        for c in alts:
            ctx = context.build(folder, {jid: c}); ctx["related_index"] = related_index
            r = decision.run(ctx)
            new_ids = _plan_ids(r)
            moved = len(base_ids ^ new_ids)
            out.append({"code": c, "title": occ[c]["title"], "answer": r["answer"], "people_moved": moved,
                        "entering": len(new_ids - base_ids), "leaving": len(base_ids - new_ids),
                        "headcount_affected": base_ctx["jobs"][jid]["headcount"]})
        worst = max(out, key=lambda x: x["people_moved"], default=None)
        rows.append({"job_id": jid, "title": sg["job_title"], "chosen_code": chosen, "chosen_title": occ[chosen]["title"],
                     "headcount": base_ctx["jobs"][jid]["headcount"], "alternatives": out,
                     "max_people_moved": worst["people_moved"] if worst else 0})
    return rows


if __name__ == "__main__":
    import json, os, sys
    folder = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.dirname(__file__)), "data", "sample_bank")
    sug = json.load(open(os.path.join(folder, "job_link_suggestions.json"), encoding="utf-8"))["suggestions"]
    t = time.time(); rows = compute(folder, sug)
    for r in sorted(rows, key=lambda r: -r["max_people_moved"]):
        print(r["job_id"], r["title"], r["headcount"], "max moved", r["max_people_moved"], [(a["title"][:28], a["people_moved"], a["answer"]) for a in r["alternatives"]])
    print(round(time.time() - t), "s")
