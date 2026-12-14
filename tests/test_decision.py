import os, sys
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, HERE)
from hmt import context, decision, onet


def _ctx():
    ctx = context.build(os.path.join(HERE, "data", "sample_bank"))
    rel = onet.related(); ctx["related_index"] = {c: {x["code"]: x["index"] for x in v} for c, v in rel.items()}
    return ctx


def test_sample_question_returns_the_same_numbers():
    r = decision.run(_ctx())
    assert r["answer"] == {"move": 2, "train": 63, "hire": 22, "shortfall": 33}
    assert r["do_nothing"]["gap"] == 98
    assert r["answer"]["move"] + r["answer"]["train"] + r["answer"]["hire"] + r["answer"]["shortfall"] == r["settings"]["seats"]


def test_tellers_are_not_near_but_can_backfill():
    ctx = _ctx(); r = decision.run(ctx)
    tellers = [p for p in ctx["people"] if p["job_id"] == "J001"]
    assert all(p["near_index"] is None for p in tellers)
    banker_backfill = next(b for b in r["backfill"] if b["job_id"] == "J003")
    assert any(f["job_id"] == "J001" for f in banker_backfill["from"])


def test_release_cap_holds_each_job():
    ctx = _ctx(); r = decision.run(ctx, {"release_cap_pct": 10})
    import collections
    moved = collections.Counter(x["job_id"] for x in r["plan"]["move"] + r["plan"]["train"])
    for jid, n in moved.items():
        assert n <= int(ctx["jobs"][jid]["headcount"] * 0.10)


def test_every_number_in_sentence_is_in_the_run():
    import re
    r = decision.run(_ctx())
    nums = {int(x) for x in re.findall(r"\d+", r["sentence"])}
    assert nums <= set(r["answer"].values())
