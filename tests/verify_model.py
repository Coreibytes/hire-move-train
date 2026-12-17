#!/usr/bin/env python3
"""Model regression checks (supplied by the reviewer; run from the repo root: python3 tests/verify_model.py .)
Regression checks for Coreibytes/hire-move-train. Run with Python 3.10+ and Node.
Usage: python3 verify_hire_move_train.py [path/to/repository]
Exit 1 indicates a failed check. Test fixtures are created in a temporary directory.
This checks the model and sample data. The separate brief covers UI and export QA.
"""
import json
import subprocess
import sys
import tempfile
from collections import Counter
from pathlib import Path
from shutil import copytree, copyfile

sys.dont_write_bytecode = True
ROOT = Path(sys.argv[1] if len(sys.argv) > 1 else ".").resolve()
sys.path.insert(0, str(ROOT))
from hmt import decision, bank, door_check

D = json.loads((ROOT / "site/data.json").read_text(encoding="utf-8"))
checks, failures = 0, 0
def check(label, ok, detail=""):
    global checks, failures
    checks += 1
    failures += int(not ok)
    print("PASS" if ok else "FAIL", label, detail)

# Use the same prepared input to isolate decision logic from the data adapters.
# Keep the repository's raw-file parity tests too.
tests = {
    "default": ({}, {}),
    "near 8": ({"near_depth": 8}, {}),
    **{f"cap {n}": ({"release_cap_pct": n}, {}) for n in (65, 90, 95)},
    "Personal Banker / Personal Financial Advisors": ({}, {"J003": "13-2052.00"}),
    "Personal Banker / Loan Officers": ({}, {"J003": "13-2072.00"}),
    "Personal Banker / New Accounts Clerks": ({}, {"J003": "43-4141.00"}),
    "Compliance Analyst / Financial Examiners": ({}, {"J019": "13-2061.00"}),
    "Loan Processor / Interviewers": ({}, {"J009": "43-4111.00"}),
    "one seat": ({"release_cap_pct": 100, "seats": 1}, {}),
    **{f"hours {n}": ({"study_hours_per_week": n}, {}) for n in (5, 8, 20, 60, 80)}
}
js = r"""
const H=require('./site/decide.js'), d=require('./site/data.json');
const cases=JSON.parse(require('fs').readFileSync(0,'utf8'));
const runs={};
for (const [name,[s,l]] of Object.entries(cases)){
  const {answer,plan,backfill,backfill_summary,cost,time,release_cap}=H.decide(d,s,l);
  runs[name]={answer,plan,backfill,backfill_summary,cost,time,release_cap};
}
let extreme;
try {extreme=H.scenarios(d,{seats:5000,months:1})} catch (e) {extreme=String(e)}
process.stdout.write(JSON.stringify({people:H.prepare(d).people,runs,extreme}));
"""
out = json.loads(subprocess.check_output(["node","-e",js], cwd=ROOT, input=json.dumps(tests), text=True))
R = out["runs"]
ctx = dict(D, people=out["people"])
people = {p["employee_id"]: p for p in out["people"]}

def advisors(run):
    return [p["employee_id"] for k in ("move","train") for p in run["plan"][k]]

def maximum(run, overrides, links):
    """Independent augmenting-path matcher. All candidates in one source job share edges."""
    s = dict(D["settings"], **overrides)
    jobs = D["jobs"]
    codes = {j:links.get(j, v["onet_code"]) for j,v in jobs.items()}
    selected = set(advisors(run))
    holes = Counter(people[e]["job_id"] for e in selected)
    eligible = Counter(p["job_id"] for e,p in people.items() if e not in selected and not p["in_seat"])
    capacities = {j:v["headcount"]*s["release_cap_pct"]//100-holes[j] for j,v in jobs.items()}
    def allowed(src, dst):
        ix = D["related_index"].get(codes[src],{}).get(codes[dst])
        return src != dst and ix is not None and ix <= s["near_depth"]
    slots = [(j,i) for j,n in holes.items() for i in range(n)]
    edges = {j:[slot for slot in slots if allowed(j,slot[0])] for j in eligible}
    matches = {}
    def augment(src, seen):
        for slot in edges[src]:
            if slot in seen:
                continue
            seen.add(slot)
            if slot not in matches or augment(matches[slot],seen):
                matches[slot] = src
                return True
        return False
    for src in sorted(eligible):
        for _ in range(min(capacities[src], eligible[src])):
            if not augment(src,set()):
                break
    used, taken, counts = set(), Counter(), Counter()
    legal = len(selected) == len(advisors(run)) and min(capacities.values()) >= 0
    for b in run["backfill"]:
        dst = b["job_id"]
        for e in b["ids"]:
            p = people[e]
            src = p["job_id"]
            legal &= e not in selected and e not in used and not p["in_seat"] and allowed(src,dst)
            used.add(e)
            taken[src] += 1
            counts[dst] += 1
            legal &= taken[src] <= capacities[src] and counts[dst] <= holes[dst]
    return len(matches), legal and len(used)==run["backfill_summary"]["allocated"]

baseline = R["default"]
check("baseline staffing",baseline["answer"]==dict(move=2,train=63,hire=22,shortfall=33))
check("baseline first round",baseline["backfill_summary"]["allocated"]==39 and baseline["cost"]["total_with_backfill"]==2824500)
for name,(settings,links) in tests.items():
    r = R[name]
    limit,legal = maximum(r,settings,links)
    n = r["backfill_summary"]["allocated"]
    check(name,legal and n==limit,f"assigned {n}, possible {limit}, constraints respected {legal}")
    if links:
        a,b = set(advisors(baseline)),set(advisors(r))
        print(f"     stayed {len(a&b)}, out {len(a-b)}, in {len(b-a)}, direct {r['cost']['total']:,}, first-round total {r['cost']['total_with_backfill']:,}")
check("one vacancy at 100% cap has zero cap exclusions", R["one seat"]["release_cap"]["candidates_held_back"]==0)
for hours in (5,8,20,60,80):
    py = decision.run(ctx, {"study_hours_per_week":hours})
    web = R[f"hours {hours}"]
    def rows(r):
        return [(p["employee_id"],p["courses"],p["hours"],p["weeks"]) for p in r["plan"]["train"]]
    delta = sorted(set(advisors(web)) ^ set(advisors(py)))
    x,y = web["time"]["course_hours_total"],py["time"]["course_hours_total"]
    check(f"per-person parity at {hours} h/week",rows(py)==rows(web) and x==y and advisors(py)==advisors(web),
          f"JS/Python course hours {x}/{y}, differing members {delta}")

def extreme_ok(rows):
    if not isinstance(rows,list) or len(rows)<2:
        return False
    return all((r.get("feasible") is False or r.get("status")=="infeasible")
               or (sum(r[k] for k in ("move","train","hire","shortfall"))==5000
                   and r["shortfall"]>0 and r["hires_per_month"]<=1000) for r in rows)
try:
    py_extreme = decision.scenarios(ctx,{"seats":5000,"months":1})
except Exception as exc:
    py_extreme = str(exc)
for engine,rows in (("JS",out["extreme"]),("Python",py_extreme)):
    check(engine+" handles 5,000 seats in 1 month",extreme_ok(rows),rows if isinstance(rows,str) else "")

with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp)
    clean = root/"clean"
    bank.generate(str(clean))
    bank.plant_mistakes(str(clean),str(root/"broken"))
    settings = json.loads((clean/"bank_settings.json").read_text(encoding="utf-8"))
    check("regenerated allowance",settings.get("cost_backfill_per_seat_usd")==2500)
    check("generated bank passes",door_check.check_delivery(str(clean))["passed"])
    bad = door_check.check_delivery(str(root/"broken"))
    check("five planted mistakes",not bad["passed"] and len(bad["findings"])==5)
    for case in ("missing", "duplicate", "empty", "extra cell"):
        path = root/case
        copytree(clean,path)
        p = next(path.glob("TechWolf_Certification_*.csv"))
        if case=="missing":
            p.unlink()
        elif case=="duplicate":
            stamp = "130000" if p.stem[-6:]!="130000" else "140000"
            copyfile(p,p.with_name(p.stem[:-6]+stamp+".csv"))
        elif case=="empty":
            p.write_text("",encoding="utf-8")
        else:
            lines = p.read_text(encoding="utf-8").splitlines()
            lines[1] += ",extra"
            p.write_text("\n".join(lines)+"\n",encoding="utf-8")
        try:
            result = door_check.check_delivery(str(path))
            check("reject certificate file / "+case,not result["passed"] and bool(result["findings"]))
        except Exception as exc:
            check("reject certificate file / "+case,False,f"unexpected exception {type(exc).__name__}")
print(f"{checks} checks, {failures} failed")
sys.exit(int(failures>0))
