import os, sys
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, HERE)
from hmt import door_check


def test_good_delivery_passes():
    res = door_check.check_delivery(os.path.join(HERE, "data", "sample_bank"))
    assert res["passed"], res["findings"][:5]
    assert res["files"]["TechWolf_Employee_Information"]["rows"] == 600


def test_broken_delivery_fails_on_each_planted_mistake():
    res = door_check.check_delivery(os.path.join(HERE, "data", "sample_bank_broken"))
    assert not res["passed"]
    rules = {f["rule"] for f in res["findings"]}
    assert {"checklist-9", "checklist-5", "spec-foreign-key", "checklist-7", "checklist-6"} <= rules, rules
    assert len(res["findings"]) == 5
