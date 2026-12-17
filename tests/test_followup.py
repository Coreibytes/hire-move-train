"""Regression tests for the second review pass: model-specific delivery checks, rounding ties, exact pace, strict link parsing."""
import json, os, shutil, subprocess, sys, pytest
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)
SAMPLE = os.path.join(HERE, "data", "sample_bank")
from hmt import context, decision, door_check, report, onet


def _ctx():
    c = context.build(SAMPLE); c["related_index"] = {k: {x["code"]: x["index"] for x in v} for k, v in onet.related().items()}; return c



def _copy(tmp_path):
    d = tmp_path / "drop"; shutil.copytree(SAMPLE, d); return str(d)


def _rules(folder):
    res = door_check.check_delivery(folder); return res, {f["rule"] for f in res["findings"]}


def test_unreadable_course_duration_is_rejected_with_row(tmp_path):
    d = _copy(tmp_path); f = [x for x in os.listdir(d) if x.startswith("TechWolf_Course_Information")][0]
    p = os.path.join(d, f); t = open(p, encoding="utf-8").read().replace(",6h\n", ",abc\n", 1); open(p, "w", encoding="utf-8").write(t)
    res, rules = _rules(d)
    assert not res["passed"] and "model-course-duration" in rules
    hit = [x for x in res["findings"] if x["rule"] == "model-course-duration"][0]
    assert hit["row"] == 2 and hit["file"] == f and hit["action"]


def test_job_without_a_reviewed_link_is_rejected(tmp_path):
    d = _copy(tmp_path); p = os.path.join(d, "job_links_reviewed.csv")
    lines = [l for l in open(p, encoding="utf-8").read().split("\n") if not l.startswith("J003,")]; open(p, "w", encoding="utf-8").write("\n".join(lines))
    res, rules = _rules(d)
    assert not res["passed"] and "model-link" in rules and any("J003" in x["message"] for x in res["findings"])


@pytest.mark.parametrize("content,needle", [("{}", "required settings missing"), ("not json", "not valid JSON"), ('{"seats": "many"}', "required settings missing")])
def test_bad_settings_file_is_rejected(tmp_path, content, needle):
    d = _copy(tmp_path); open(os.path.join(d, "bank_settings.json"), "w", encoding="utf-8").write(content)
    res, rules = _rules(d)
    assert not res["passed"] and "model-settings" in rules and any(needle in x["message"] for x in res["findings"])


def test_each_model_failure_stops_before_any_calculation(tmp_path, monkeypatch):
    d = _copy(tmp_path); open(os.path.join(d, "bank_settings.json"), "w", encoding="utf-8").write("{}")
    calls = []
    monkeypatch.setattr(context, "build", lambda *a, **k: calls.append("build"))
    monkeypatch.setattr(decision, "run", lambda *a, **k: calls.append("run"))
    with pytest.raises(report.DeliveryRejected):
        report.build_data(d)
    assert calls == []


def test_rounding_tie_matches_javascript():
    ctx = _ctx()
    r = decision.run(ctx, {"seats": 80, "cost_training_per_person_usd": 9040})
    assert r["cost"]["per_filled_seat"] == 15557  # the exact value is 15556.5; halves round up in both engines, not to even
    assert decision._r0(0.5) == 1 and decision._r0(1.5) == 2 and decision._r0(2.5) == 3


def test_required_pace_is_an_exact_ceiling():
    ctx = _ctx()
    sc = decision.scenarios(ctx, {"seats": 11, "months": 5})
    hire_only = [x for x in sc if x.get("release_cap_pct") == 0 and x.get("hire") == 11]
    assert hire_only and hire_only[0]["hires_per_month"] == 2.2


@pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")
def test_mixed_bad_link_is_refused_as_a_unit():
    script = f"""const S=require({json.dumps(os.path.join(HERE,'site','settings.js'))});global.HMTS=S;global.HMT=require({json.dumps(os.path.join(HERE,'site','decide.js'))});
const d=JSON.parse(require('fs').readFileSync({json.dumps(os.path.join(HERE,'site','data.json'))},'utf8'));
const q=S.parseQuery(d,'?seats=100&months=invalid');console.log(JSON.stringify({{seats:q.settings.seats,def:S.defaults(d).seats,n:q.errors.length}}));"""
    out = json.loads(subprocess.check_output(["node", "-e", script], text=True))
    assert out["n"] == 1 and out["seats"] == out["def"]
