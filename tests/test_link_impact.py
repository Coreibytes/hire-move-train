import json, os, sys
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, HERE)
DATA = json.load(open(os.path.join(HERE, "site", "data.json"), encoding="utf-8"))


def test_link_impact_covers_every_job_but_the_target():
    ids = {r["job_id"] for r in DATA["link_impact"]}
    assert DATA["target"]["job_id"] not in ids and len(ids) == DATA["counts"]["jobs"] - 1


def test_personal_banker_is_the_link_that_matters_most():
    top = max(DATA["link_impact"], key=lambda r: r["max_people_moved"])
    assert top["job_id"] == "J003" and 0 < top["max_people_moved"] <= top["headcount"] + 200
    for r in DATA["link_impact"]:
        for a in r["alternatives"]:
            assert a["code"] != r["chosen_code"] and a["people_moved"] >= 0
            assert sum(a["answer"].values()) == DATA["settings"]["seats"]


def test_limits_text_quotes_the_computed_number_not_a_headcount():
    top = max(DATA["link_impact"], key=lambda r: r["max_people_moved"])
    text = " ".join(DATA["cannot_tell"])
    assert f"up to {top['max_people_moved']} people" in text and "moves 70 people" not in text
