"""The browser's decision run (site/decide.js) must give the same numbers as hmt/decision.py."""
import json, os, subprocess, sys, shutil, pytest
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)
from hmt import context, decision, onet

SETTINGS = [{}, {"near_depth": 6, "ready_min": 9}, {"release_cap_pct": 40, "seats": 80}, {"months": 12, "hires_per_month": 3, "licence_study_weeks": 30},
            {"study_hours_per_week": 2, "seats": 200}, {"release_cap_pct": 0}, {"ready_min": 0}, {"hires_per_month": 3.06}, {"release_cap_pct": 100, "near_depth": 20, "cost_backfill_per_seat_usd": 0}]


@pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")
def test_js_matches_python():
    ctx = context.build(os.path.join(HERE, "data", "sample_bank"))
    rel = onet.related(); ctx["related_index"] = {c: {x["code"]: x["index"] for x in v} for c, v in rel.items()}
    script = f"""const H=require({json.dumps(os.path.join(HERE,'site','decide.js'))});const d=JSON.parse(require('fs').readFileSync({json.dumps(os.path.join(HERE,'site','data.json'))},'utf8'));
const out=JSON.parse(process.argv[1]).map(s=>{{const r=H.decide(d,s);return {{answer:r.answer,do_nothing:r.do_nothing,groups:r.groups,cost:r.cost,time:r.time,narrative:r.narrative,flags:r.flags,backfill_summary:r.backfill_summary,
plan:[r.plan.move.map(x=>x.employee_id),r.plan.train.map(x=>[x.employee_id,x.courses,x.hours])],backfill:r.backfill.map(b=>[b.job_id,b.seats_left,b.candidates,b.available,b.allocated,b.from]),
sensitivity:H.sensitivity(d,s),scenarios:H.scenarios(d,s)}}}});console.log(JSON.stringify(out));"""
    js = json.loads(subprocess.check_output(["node", "-e", script, json.dumps(SETTINGS)], text=True))
    for s, j in zip(SETTINGS, js):
        r = decision.run(ctx, s)
        assert j["answer"] == r["answer"], s
        assert j["do_nothing"] == r["do_nothing"], s
        assert j["groups"] == r["groups"], s
        assert j["cost"] == r["cost"], s
        assert j["narrative"] == r["narrative"], s
        assert j["flags"] == r["flags"], s
        assert j["backfill_summary"] == r["backfill_summary"], s
        assert j["plan"] == [[x["employee_id"] for x in r["plan"]["move"]], [[x["employee_id"], x["courses"], x["hours"]] for x in r["plan"]["train"]]], s
        assert j["backfill"] == [[b["job_id"], b["seats_left"], b["candidates"], b["available"], b["allocated"], b["from"]] for b in r["backfill"]], s
        assert abs(j["time"]["longest_training_weeks"] - r["time"]["longest_training_weeks"]) < 0.11, s
        assert j["sensitivity"] == decision.sensitivity(ctx, s), s
        assert j["scenarios"] == decision.scenarios(ctx, s), s


@pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")
def test_js_refuses_the_same_bad_inputs():
    script = f"""const H=require({json.dumps(os.path.join(HERE,'site','decide.js'))});const d=JSON.parse(require('fs').readFileSync({json.dumps(os.path.join(HERE,'site','data.json'))},'utf8'));
const bads=[{{hires_per_month:-1}},{{seats:0}},{{release_cap_pct:101}},{{ready_min:16}},{{seats:12.5}},{{seats:NaN}}];console.log(JSON.stringify(bads.map(b=>{{try{{H.decide(d,b);return 'ok'}}catch(e){{return 'refused'}}}})));"""
    out = json.loads(subprocess.check_output(["node", "-e", script], text=True))
    assert out == ["refused"] * 6
