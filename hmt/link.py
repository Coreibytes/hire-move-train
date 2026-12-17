"""Link each bank job to a standard occupation (O*NET-SOC code).

Step 1, code: exact match of the bank title against O*NET titles and the Sample of Reported Titles.
Step 2, model: TechWolf's open JobBERT-v2 (MIT, huggingface.co/TechWolf/JobBERT-v2) scores the bank's job TITLE
        against every O*NET occupation title; the top three become suggestions. It does not read the description.
Step 3, person: a reviewer reads the job description and confirms one code per job in data/sample_bank/job_links_reviewed.csv. Only the
        reviewed file feeds the tables. Suggestions are evidence, never the answer.
"""
from __future__ import annotations
import csv, json, os, sys
from . import onet

HERE = os.path.dirname(os.path.dirname(__file__))
MODEL = "TechWolf/JobBERT-v2"


def suggest(jobs: list[dict], top: int = 3) -> list[dict]:
    import numpy as np
    from sentence_transformers import SentenceTransformer
    occ = onet.occupations()
    codes = sorted(occ)
    titles = [occ[c]["title"] for c in codes]
    reported = {}
    for t, c, row in onet.reported_titles():
        reported.setdefault(t.lower(), []).append((c, row))
    model = SentenceTransformer(MODEL)
    occ_emb = model.encode(titles, normalize_embeddings=True, batch_size=64)
    out = []
    for j in jobs:
        exact = [c for c in codes if occ[c]["title"].lower() == j["job_title"].lower()]
        rep = reported.get(j["job_title"].lower(), [])
        q = model.encode([j["job_title"]], normalize_embeddings=True)[0]
        sims = occ_emb @ q
        order = np.argsort(-sims)[:top]
        out.append({"job_id": j["job_id"], "job_title": j["job_title"],
                    "exact_onet_title": exact, "reported_title_codes": sorted({c for c, _ in rep}),
                    "jobbert_top": [{"code": codes[i], "title": titles[i], "score": round(float(sims[i]), 3)} for i in order]})
    return out


def load_reviewed(path=None) -> dict[str, dict]:
    path = path or os.path.join(HERE, "data", "sample_bank", "job_links_reviewed.csv")
    with open(path, encoding="utf-8", newline="") as f:
        return {r["job_id"]: r for r in csv.DictReader(f)}


if __name__ == "__main__":
    folder = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "data", "sample_bank")
    import glob
    with open(glob.glob(os.path.join(folder, "TechWolf_Job_Information_*.csv"))[0], encoding="utf-8", newline="") as f:
        jobs = list(csv.DictReader(f))
    res = suggest(jobs)
    with open(os.path.join(folder, "job_link_suggestions.json"), "w", encoding="utf-8") as f:
        json.dump({"model": MODEL, "onet": onet.ONET_VERSION, "suggestions": res}, f, indent=1)
    for r in res:
        print(r["job_id"], r["job_title"], "| exact:", r["exact_onet_title"], "| reported:", r["reported_title_codes"], "|", [(x["code"], x["title"], x["score"]) for x in r["jobbert_top"]])
