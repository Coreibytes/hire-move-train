"""Test closeness scores against O*NET's own expert-reviewed Related Occupations list before trusting any of them.

For every occupation with a related list, each score ranks all other occupations; the measure is how many of
O*NET's ten closest (index 1-10) the score put in its own top ten, averaged over all targets. Writes
docs/score_test.md and site/score_test.json.
"""
from __future__ import annotations
import json, os, collections
import numpy as np
from . import onet

HERE = os.path.dirname(os.path.dirname(__file__))


def main():
    occ = onet.occupations(); rel = onet.related(); dwa = onet.dwa_names(); od = onet.occupation_dwas()
    codes = sorted(c for c in rel if c in od)
    idx = {c: i for i, c in enumerate(codes)}
    n = len(codes)
    dwa_sets = [set(od[c]) for c in codes]
    iwa_sets = [{dwa[d]["iwa"] for d in od[c]} for c in codes]
    # share of the target's activities the other job also has (exact and group)
    def share_matrix(sets):
        m = np.zeros((n, n))
        for i in range(n):
            for j in range(n):
                if i != j and sets[i]:
                    m[i, j] = len(sets[i] & sets[j]) / len(sets[i])
        return m
    dwa_m, iwa_m = share_matrix(dwa_sets), share_matrix(iwa_sets)
    # JobBERT-v2 on titles
    from sentence_transformers import SentenceTransformer
    model = SentenceTransformer("TechWolf/JobBERT-v2")
    emb = model.encode([occ[c]["title"] for c in codes], normalize_embeddings=True, batch_size=64)
    jb_m = emb @ emb.T; np.fill_diagonal(jb_m, -1)
    def z(m):
        mu, sd = m.mean(axis=1, keepdims=True), m.std(axis=1, keepdims=True) + 1e-9
        return (m - mu) / sd
    combo = z(dwa_m) + z(iwa_m) + z(jb_m)
    measures = {"activities, exact wording": dwa_m, "activities, same O*NET group": iwa_m, "JobBERT-v2 on titles only": jb_m, "all three combined": combo}
    results = {}
    examples = {}
    for name, m in measures.items():
        hits = []
        for i, c in enumerate(codes):
            primary = [x["code"] for x in rel[c] if x["index"] <= 10 and x["code"] in idx]
            top = np.argsort(-m[i])[:10]
            hits.append(len(set(codes[t] for t in top) & set(primary)))
        results[name] = round(float(np.mean(hits)), 2)
        i = idx["13-2052.00"]
        examples[name] = [occ[codes[t]]["title"] for t in np.argsort(-m[i])[:8]]
    out = {"targets": n, "measure": "O*NET's ten closest found in the score's top ten, mean over all targets", "results": results,
           "advisor_top8": examples, "advisor_onet_top8": [occ[x["code"]]["title"] for x in rel["13-2052.00"][:8]]}
    os.makedirs(os.path.join(HERE, "site"), exist_ok=True)
    json.dump(out, open(os.path.join(HERE, "site", "score_test.json"), "w"), indent=1)
    with open(os.path.join(HERE, "docs", "score_test.md"), "w", encoding="utf-8") as f:
        f.write("# Score test: do not write your own closeness score\n\n")
        f.write(f"Reference: O*NET 31.0 Related Occupations (expert-reviewed, 20 per occupation). Targets: {n} occupations. Measure: how many of O*NET's ten closest each score placed in its own top ten, averaged.\n\n| Score | Found, out of 10 |\n| --- | --- |\n")
        for k, v in results.items():
            f.write(f"| {k} | {v} |\n")
        f.write("\nFor Personal Financial Advisors, O*NET's closest eight: " + "; ".join(out["advisor_onet_top8"]) + ".\n\n")
        for k, v in examples.items():
            f.write(f"- **{k}** put first: " + "; ".join(v) + ".\n")
        f.write("\nConclusion: no score here reproduces the expert list. The run therefore uses O*NET's list itself for *near* and uses the scores only to suggest links and to show *similar* activities. A new score is tested here before it is trusted.\n")
    print(json.dumps(out, indent=1))


if __name__ == "__main__":
    main()
