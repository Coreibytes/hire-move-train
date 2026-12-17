# Hire, move or train?

**Unofficial practice model. Not affiliated with TechWolf.** Built by Habib Ferdous in December 2026 as a practice client engagement for a solutions consultant role: an invented US bank asks *"We need 120 more financial advisors in 18 months. Do we hire them, move people we already have, or train people?"* The system answers with a number for each option and shows the rows behind every number.

**Live page:** https://coreibytes.github.io/hire-move-train/ (answer page with settings, evidence and a downloadable PDF report).

## What is real and what stands in

| Real | Sample or stand-in |
| --- | --- |
| O*NET 31.0 database (occupations, related occupations, work activities, tasks), CC BY 4.0 | The bank, its 600 people (IDs only), its courses, licences, requisitions and unit costs |
| BLS Occupational Outlook Handbook figures, collected by hand and dated | The job-to-occupation link table (confirmed by one reviewer, me) and the course tags |
| TechWolf's open JobBERT-v2 model (MIT), used to suggest links and in the score test | Four parts that stand in for TechWolf's product: the activity tables, the near/ready match, the market data, and (next) a practice MCP server |
| TechWolf's published file formats and data checklist, used as written | Nothing here calls TechWolf's product |

## The four steps in the posting, and where each one is

1. **Map the architecture:** `docs/system_map.md`
2. **Design the integration:** `docs/integration_design_and_scope.md` (file route for a bank on Oracle, door check, refresh, open questions)
3. **Define the scope:** the scope table in the same document
4. **Explain it to a CHRO:** `site/Hire_Move_Train_Report.pdf`, a three-page report (answer, job-title experiment, data check, method and limits) built from the same run by `node tools/make_pdf.js`

Plus `docs/security_questions.md` (a bank security lead's questions answered from TechWolf's public docs) and `docs/score_test.md` (why the run does not use a home-made closeness score).

## How it runs

```
pip install -r requirements.txt
python -m hmt.bank                       # regenerate the sample bank and the broken copy (deterministic)
python -m hmt.door_check data/sample_bank          # exit 0; the broken copy exits 1 with five findings
HF_HUB_DISABLE_XET=1 python -m hmt.link            # JobBERT-v2 suggestions -> data/sample_bank/job_link_suggestions.json
HF_HUB_DISABLE_XET=1 python -m hmt.score_test      # closeness scores vs O*NET's related list
python -m hmt.report                               # writes site/data.json
pytest -q                                          # door check, decision run, number check, browser/Python parity (needs node)
cd site && python -m http.server 8000              # open http://localhost:8000
```

The decision run (`hmt/decision.py`) is plain code; `site/decide.js` is the same run in the browser so the HR lead can change a setting and see the answer move. `tests/test_parity.py` checks the two agree, for the run, the sensitivity table and the scenarios.

What the run does, in order:

- **Validates the settings.** Every input has a range (`BOUNDS`); out-of-range or non-numeric values are refused, in Python and in the browser, and the page keeps the last valid answer.
- **One active scenario.** The answer, the evidence, the sensitivity table and the PDF report all derive from the same settings. The bank's past hiring pace is kept separately and any typed pace is labelled *assumed* everywhere it appears.
- **Shortest qualifying path.** A person below the ready threshold gets the cheapest set of catalogue courses, by hours, that lifts them to it; someone already at the threshold gets no course, only the missing licence. (The earlier rule assigned a course for every missing activity and overstated training by about seven times.)
- **Backfill allocation.** Vacated seats are refilled by a deterministic minimum-cost maximum matching (successive shortest paths, fixed edge order, identical in Python and JavaScript). Each source job can release at most floor(headcount × cap) people, minus its own advisor departures; ties go to the smaller total relatedness rank, then stable job and employee IDs. The model stops after one round. The page shows eligible versus releasable people, how many seats are refilled, and how many stay open.
- **Costs that compare like with like.** Direct cost per filled seat, the cost of hiring the same number of seats outside, and an optional per-seat backfill allowance typed by the HR lead.
- **Link impact.** Every alternative job-to-occupation link is run through the whole decision (`hmt/link_impact.py`), so the page shows which links change the plan and for how many people. A reviewer's time goes to those rows.
- **Adoption plan.** A short rollout block generated from the run: change lead, managers first, then people, and what "adopted" means.
- **Three scenarios.** *Balanced* (the bank's cap, hiring raised only as needed), *Lowest first-round estimate among tested caps* (cap searched 0–100% in 5-point steps; any cap other than the bank's is flagged as a policy exception), and *Lowest disruption* (nobody moves). Each is a full rerun. A scenario whose required hiring pace exceeds the 1,000 per month limit is shown as infeasible and never wins.
- **Pricing scope.** Direct cost covers training and outside hiring for the advisor gap. The first-round estimate adds the cost of refilling jobs vacated by internal moves, priced as outside hires without a recruiting timetable. Seats left open after internal matching are reported separately from that cost.
- **Reports.** *Sample PDF · bank defaults* is the checked-in PDF. *Print current plan* prints the page's live settings, selected job and alternative; it is disabled while inputs are invalid or the data check blocks.
- **Checks.** `python3 tests/verify_model.py .` (model audit), `pytest`, and `node tests/browser/regression.js` and `node tests/browser/followup_checks.cjs` (320/390/768/1440 px and the second-review cases; needs `npm install` and Playwright's Chromium).

## Seven habits that make it production grade

1. Files are checked at the door; a failed file stops there (five planted mistakes in `data/sample_bank_broken`, five findings).
2. Every number links to its source rows, with the source's version and date.
3. Code does the sums; a test checks that every number in the answer sentence is in the run.
4. People decide four things: each job link, each course tag, the two settings, and the final plan.
5. People are IDs. Next: a read-only practice MCP server over the same tables, a reason on every call, inputs logged and never results.
6. Next: a path for each failure (market feed down, licence file missing).
7. A fixed test set runs before every change (CI): the door check, the sample answer, refused inputs, extreme valid inputs, backfill without double counting, and browser/Python parity.

## Licences and credits

O*NET 31.0 Database by the U.S. Department of Labor, Employment and Training Administration, used under the CC BY 4.0 license; O*NET® is a trademark of USDOL/ETA. BLS figures from the Occupational Outlook Handbook. JobBERT-v2 by TechWolf, MIT license. This repository's own code: MIT.
