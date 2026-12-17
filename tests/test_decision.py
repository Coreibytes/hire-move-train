import collections, os, re, sys
import pytest
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, HERE)
from hmt import context, decision, onet


def _ctx():
    ctx = context.build(os.path.join(HERE, "data", "sample_bank"))
    rel = onet.related(); ctx["related_index"] = {c: {x["code"]: x["index"] for x in v} for c, v in rel.items()}
    return ctx


CTX = _ctx()


def test_sample_question_returns_the_same_numbers():
    r = decision.run(CTX)
    assert r["answer"] == {"move": 2, "train": 63, "hire": 22, "shortfall": 33}
    assert r["do_nothing"]["gap"] == 98
    assert r["answer"]["move"] + r["answer"]["train"] + r["answer"]["hire"] + r["answer"]["shortfall"] == r["settings"]["seats"]


def test_tellers_are_not_near_but_can_backfill():
    r = decision.run(CTX)
    tellers = [p for p in CTX["people"] if p["job_id"] == "J001"]
    assert all(p["near_index"] is None for p in tellers)
    # tellers are near the banker jobs: they appear as candidates for a vacated banker seat
    banker = next(b for b in r["backfill"] if b["job_id"] == "J003")
    assert banker["candidates"] > 0


def test_release_cap_holds_each_job():
    r = decision.run(CTX, {"release_cap_pct": 10})
    moved = collections.Counter(x["job_id"] for x in r["plan"]["move"] + r["plan"]["train"])
    for jid, n in moved.items():
        assert n <= int(CTX["jobs"][jid]["headcount"] * 0.10)


def test_every_number_in_sentence_is_in_the_run():
    r = decision.run(CTX)
    nums = {int(x) for x in re.findall(r"\d+", r["sentence"])}
    assert nums <= set(r["answer"].values())


# P0: training path is the shortest qualifying one
def test_nobody_at_threshold_is_assigned_a_course():
    r = decision.run(CTX)
    ready_min = CTX["settings"]["ready_min"]
    for x in r["group_rows"]["train"]:
        if x["ready"] >= ready_min:
            assert x["courses"] == [] and x["hours"] == 0 and x["needs_licence"]
        else:
            assert x["ready_after"] >= ready_min
            assert len(x["courses"]) >= 1


def test_path_is_the_cheapest_cover():
    ids = [d["id"] for d in CTX["target"]["dwas"]]; bit = {d: i for i, d in enumerate(ids)}
    courses = sorted((cid, float(c["hours"]), sum(1 << bit[d] for d in set(c["teaches"]) if d in bit)) for cid, c in CTX["courses"].items())
    courses = [c for c in courses if c[2]]
    hours = {c[0]: c[1] for c in courses}
    missing = sum(1 << bit[d] for d in ids)  # someone who has shown nothing
    path = decision._best_path(missing, 3, courses)
    assert path is not None
    chosen, h, covered = path
    assert covered >= 3 and abs(sum(hours[c] for c in chosen) - h) < 1e-9
    # no single course that covers 3 is cheaper than the chosen set
    for cid, hrs, mask in courses:
        if bin(mask & missing).count("1") >= 3:
            assert hrs >= h
    assert decision._best_path(missing, 99, courses) is None
    assert decision._best_path(missing, 0, courses) == ([], 0.0, 0)


def test_training_hours_fell_against_the_assign_everything_rule():
    r = decision.run(CTX)
    assert r["time"]["course_hours_total"] < 1000  # was 1,790 when every missing activity got a course
    assert r["time"]["longest_training_weeks"] < 20


# P0: one active scenario feeds every output
def test_assumed_pace_is_labelled_and_history_kept():
    r = decision.run(CTX, {"hires_per_month": 3.06})
    assert r["answer"] == {"move": 2, "train": 63, "hire": 55, "shortfall": 0}
    assert r["do_nothing"]["pace_assumed"] and r["do_nothing"]["pace_history"] == CTX["pace"]["hires_per_month"]
    assert r["do_nothing"]["hires_at_past_pace"] == 22 and r["do_nothing"]["gap"] == 98
    assert "assumed" in r["narrative"]["pace"] and "1.21" in r["narrative"]["pace"]
    sens = decision.sensitivity(CTX, {"hires_per_month": 3.06})
    assert all(s["hire"] >= 22 for s in sens) and any(s["shortfall"] == 0 for s in sens)


# P0: validation
@pytest.mark.parametrize("bad", [{"hires_per_month": -1}, {"seats": 0}, {"months": 0}, {"release_cap_pct": 101}, {"ready_min": 16}, {"near_depth": 0}, {"study_hours_per_week": 0}, {"cost_external_hire_usd": -5}, {"seats": 12.5}, {"seats": float("nan")}])
def test_bad_inputs_are_refused(bad):
    with pytest.raises(ValueError):
        decision.run(CTX, bad)


def test_extreme_but_valid_inputs_stay_consistent():
    for o in ({"release_cap_pct": 0}, {"hires_per_month": 1000}, {"seats": 1}, {"ready_min": 0}, {"ready_min": 15}, {"months": 1}, {"near_depth": 20, "release_cap_pct": 100}, {"study_hours_per_week": 0.5}):
        r = decision.run(CTX, o); a = r["answer"]
        assert min(a.values()) >= 0 and sum(a.values()) == r["settings"]["seats"]
        assert r["cost"]["total"] >= 0 and r["backfill_summary"]["allocated"] <= r["backfill_summary"]["vacated"]
    r = decision.run(CTX, {"release_cap_pct": 0})
    assert r["answer"]["move"] == 0 and r["answer"]["train"] == 0 and r["backfill"] == []
    assert r["narrative"]["refill"].startswith("Nobody moves")
    assert decision.run(CTX, {"hires_per_month": 1000})["answer"]["shortfall"] == 0


# P1: backfill allocates each person once, and the release cap limits every source job in total
def test_backfill_respects_the_release_cap_for_every_source_job():
    for cap_pct in (10, 25, 60):
        r = decision.run(CTX, {"release_cap_pct": cap_pct})
        by_id = {p["employee_id"]: p["job_id"] for p in CTX["people"]}
        released = collections.Counter(x["job_id"] for x in r["plan"]["move"] + r["plan"]["train"])
        ids = [i for b in r["backfill"] for i in b["ids"]]
        assert len(ids) == len(set(ids)), "someone refills two seats"
        moved = {x["employee_id"] for x in r["plan"]["move"] + r["plan"]["train"]}
        assert not (set(ids) & moved), "a mover also refills a seat"
        for i in ids:
            released[by_id[i]] += 1
        for jid, n in released.items():
            assert n <= int(CTX["jobs"][jid]["headcount"] * cap_pct / 100), (cap_pct, jid, n)
        sm = r["backfill_summary"]
        assert sm["allocated"] == len(ids) and sm["allocated"] + sm["unfilled"] == sm["vacated"]
        assert all(b["allocated"] <= b["seats_left"] and b["allocated"] <= b["available"] <= b["candidates"] for b in r["backfill"])


def test_default_backfill_is_39_of_65_with_wealth_associates_capped_at_three():
    r = decision.run(CTX)
    assert (r["backfill_summary"]["vacated"], r["backfill_summary"]["allocated"], r["backfill_summary"]["unfilled"]) == (65, 39, 26)
    wcsa = sum(f["people"] for b in r["backfill"] for f in b["from"] if f["job_id"] == "J022")
    assert wcsa == 3 == int(CTX["jobs"]["J022"]["headcount"] * 0.25)


# P1: costs compare like with like
def test_cost_compares_equal_outcomes():
    r = decision.run(CTX)
    c = r["cost"]; sm = r["backfill_summary"]
    assert c["filled_seats"] == 87 and c["same_outcome_all_hire"] == 87 * 45000
    assert c["per_filled_seat"] == round(c["total"] / 87)
    assert c["backfill_internal"] == sm["allocated"] * 2500 and c["backfill_outside"] == sm["unfilled"] * 45000
    assert c["backfill_optional"] == c["backfill_internal"] + c["backfill_outside"]
    assert c["total_with_backfill"] == c["total"] + c["backfill_optional"]


# P1: scenarios
def test_scenarios_all_fill_the_seats_and_keep_the_current_row():
    sc = decision.scenarios(CTX)
    assert [s["name"] for s in sc] == ["Current settings", "Balanced", "Lowest first-round estimate", "Lowest disruption"]
    assert sc[0]["shortfall"] == 33
    for s in sc[1:]:
        assert s["shortfall"] == 0 and s["move"] + s["train"] + s["hire"] == 120
    assert sc[1]["hires_per_month"] == 3.06 and sc[1]["pace_assumed"]
    assert sc[3]["vacated"] == 0 and sc[3]["hire"] == 120
    assert sc[2]["cost_with_backfill"] <= min(sc[1]["cost_with_backfill"], sc[3]["cost_with_backfill"])


def test_scenarios_do_not_depend_on_which_scenario_is_showing():
    from hmt import decision
    ctx = _ctx() if "_ctx" in globals() else None
    if ctx is None:
        return
    a = [r["name"] + str((r["move"], r["train"], r["hire"])) for r in decision.scenarios(ctx, {})[1:]]
    b = [r["name"] + str((r["move"], r["train"], r["hire"])) for r in decision.scenarios(ctx, {"release_cap_pct": 0, "hires_per_month": 6.67})[1:]]
    assert a == b
