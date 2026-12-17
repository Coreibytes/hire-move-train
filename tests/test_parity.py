"""The browser's decision run (site/decide.js) must give the same numbers as hmt/decision.py."""
import json, os, subprocess, sys, shutil, pytest
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)
from hmt import context, decision, onet

SETTINGS = [{}, {"near_depth": 6, "ready_min": 9}, {"release_cap_pct": 40, "seats": 80}, {"months": 12, "hires_per_month": 3, "licence_study_weeks": 30},
            {"study_hours_per_week": 2, "seats": 200}, {"release_cap_pct": 0}, {"ready_min": 0}, {"hires_per_month": 3.06}, {"release_cap_pct": 100, "near_depth": 20, "cost_backfill_per_seat_usd": 0},
            {"study_hours_per_week": 5}, {"study_hours_per_week": 8}, {"study_hours_per_week": 20}, {"study_hours_per_week": 60}, {"study_hours_per_week": 80},
            {"seats": 5000, "months": 1}, {"seats": 1, "release_cap_pct": 100}, {"release_cap_pct": 65}, {"release_cap_pct": 90}, {"release_cap_pct": 95}, {"near_depth": 8},
            {"seats": 80, "cost_training_per_person_usd": 9040}, {"seats": 11, "months": 5}]


@pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")
def test_js_matches_python():
    ctx = context.build(os.path.join(HERE, "data", "sample_bank"))
    rel = onet.related(); ctx["related_index"] = {c: {x["code"]: x["index"] for x in v} for c, v in rel.items()}
    script = f"""const H=require({json.dumps(os.path.join(HERE,'site','decide.js'))});const d=JSON.parse(require('fs').readFileSync({json.dumps(os.path.join(HERE,'site','data.json'))},'utf8'));
const out=JSON.parse(process.argv[1]).map(s=>{{const r=H.decide(d,s);return {{answer:r.answer,do_nothing:r.do_nothing,groups:r.groups,cost:r.cost,time:r.time,narrative:r.narrative,flags:r.flags,backfill_summary:r.backfill_summary,release_cap:r.release_cap,
plan:[r.plan.move.map(x=>x.employee_id),r.plan.train.map(x=>[x.employee_id,x.courses,x.hours,x.weeks])],backfill:r.backfill.map(b=>[b.job_id,b.seats_left,b.candidates,b.available,b.allocated,b.from,b.ids]),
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
        assert j["plan"] == [[x["employee_id"] for x in r["plan"]["move"]], [[x["employee_id"], x["courses"], x["hours"], x["weeks"]] for x in r["plan"]["train"]]], s
        assert j["backfill"] == [[b["job_id"], b["seats_left"], b["candidates"], b["available"], b["allocated"], b["from"], b["ids"]] for b in r["backfill"]], s
        assert j["time"] == r["time"], s
        assert j["release_cap"] == r["release_cap"], s
        assert j["sensitivity"] == decision.sensitivity(ctx, s), s
        assert j["scenarios"] == decision.scenarios(ctx, s), s


@pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")
def test_js_refuses_the_same_bad_inputs():
    script = f"""const H=require({json.dumps(os.path.join(HERE,'site','decide.js'))});const d=JSON.parse(require('fs').readFileSync({json.dumps(os.path.join(HERE,'site','data.json'))},'utf8'));
const bads=[{{hires_per_month:-1}},{{seats:0}},{{release_cap_pct:101}},{{ready_min:16}},{{seats:12.5}},{{seats:NaN}}];console.log(JSON.stringify(bads.map(b=>{{try{{H.decide(d,b);return 'ok'}}catch(e){{return 'refused'}}}})));"""
    out = json.loads(subprocess.check_output(["node", "-e", script], text=True))
    assert out == ["refused"] * 6


LINKS = [{"J003": "43-3071.00"}, {"J003": "13-2052.00"}, {"J009": "13-2072.00", "J014": "13-2051.00"}, {"J001": "43-4141.00", "J022": "41-3031.00"}]


@pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")
def test_js_what_if_links_match_python():
    """The job-title experiment in the browser must equal a full Python rebuild with the same link changed."""
    rel = onet.related(); related_index = {c: {x["code"]: x["index"] for x in v} for c, v in rel.items()}
    script = f"""const H=require({json.dumps(os.path.join(HERE,'site','decide.js'))});const d=JSON.parse(require('fs').readFileSync({json.dumps(os.path.join(HERE,'site','data.json'))},'utf8'));
const out=JSON.parse(process.argv[1]).map(l=>{{const r=H.decide(d,{{}},l);return {{answer:r.answer,ids:r.plan.move.concat(r.plan.train).map(x=>x.employee_id).sort(),bf:r.backfill_summary,cost:r.cost}}}});console.log(JSON.stringify(out));"""
    js = json.loads(subprocess.check_output(["node", "-e", script, json.dumps(LINKS)], text=True))
    for l, j in zip(LINKS, js):
        ctx = context.build(os.path.join(HERE, "data", "sample_bank"), l); ctx["related_index"] = related_index
        r = decision.run(ctx)
        assert j["answer"] == r["answer"], l
        assert j["ids"] == sorted(x["employee_id"] for x in r["plan"]["move"] + r["plan"]["train"]), l
        assert j["bf"] == r["backfill_summary"], l
        assert j["cost"] == r["cost"], l
