"""Generate the sample bank: an invented US retail bank, about 600 people as IDs, in TechWolf's published
file formats (developers.techwolf.ai, non-standard datasource integrations). Everything here is sample data.

Files written (TechWolf format unless marked):
  TechWolf_Job_Information_<ts>.csv       job_id, job_title, job_description, skill_requirements, job_hierarchy_level_1, job_hierarchy_level_2, job_hierarchy_level_2_ID, job_hierarchy_level_2_description, active
  TechWolf_Job_Requisition_<ts>.csv       requisition_id, job_id, job_title, job_description, job_requisition_inactive
  TechWolf_Employee_Information_<ts>.csv  employee_id, assigned_position, organisational_unit_id, active
  TechWolf_Supervisory_Organization_<ts>.csv  organisational_unit_id, organisational_unit_name, organisational_unit_active, parent_organisational_unit_id, parent_organisational_unit_name
  TechWolf_Internal_Work_History_<ts>.csv external_id, employee_id, job_id, start_date, end_date
  TechWolf_Course_Information_<ts>.csv    course_id, course_title, source, course_description, course_active, course_duration
  TechWolf_Learning_History_<ts>.csv      external_id, employee_id, course_id, timestamp
  TechWolf_Certification_<ts>.csv         external_id, employee_id, certification_name, certificate_description, timestamp
  bank_requisition_dates.csv (bank's own extract, not a TechWolf format): requisition_id, opened, filled
  bank_settings.json (what the HR lead types in)
"""
from __future__ import annotations
import shutil
import csv, json, os, random, datetime as dt

TS = "20261214_120000"
BANK = "Harbor Line Bank (invented)"

JOBS = [
    # id, title, l2 family, description, skill_requirements
    ("J001", "Teller", "Retail Branch Network", "Process deposits, withdrawals, cashier's checks and payments at the teller line. Balance the cash drawer daily, verify identification and endorsements, and refer customers with account or lending needs to a banker.", "Cash handling; transaction accuracy; customer service; fraud awareness"),
    ("J002", "Senior Teller", "Retail Branch Network", "Lead the teller line: approve transactions above teller limits, open and close the vault, train new tellers and resolve escalated customer issues at the window.", "Cash controls; coaching; escalation handling; dual control procedures"),
    ("J003", "Personal Banker", "Retail Branch Network", "Open checking, savings and certificate accounts, take consumer loan and credit card applications, review customer needs and recommend deposit, card and basic investment products, and refer complex needs to advisors and loan officers.", "Needs-based conversations; account opening; consumer lending referrals; product knowledge"),
    ("J004", "Relationship Banker", "Retail Branch Network", "Manage a portfolio of affluent branch customers, hold annual reviews, recommend deposit and credit solutions, and partner with financial advisors and mortgage loan originators on referrals.", "Portfolio management; relationship reviews; referral partnership; licensing preferred"),
    ("J005", "New Accounts Representative", "Retail Branch Network", "Interview customers to open new deposit accounts, verify identity under KYC rules, explain account terms and fees, and set up online banking and debit cards.", "KYC verification; account documentation; customer onboarding"),
    ("J006", "Customer Service Representative", "Contact Center", "Answer inbound calls and chats about balances, transactions, cards and online banking, resolve disputes within policy and transfer sales opportunities to the right team.", "Call handling; dispute resolution; account systems"),
    ("J007", "Loan Officer", "Consumer and Business Lending", "Interview consumer and small-business applicants, gather financial records, assess creditworthiness, compute repayment schedules, recommend loan products and submit applications for underwriting.", "Credit assessment; financial analysis; loan products; NMLS registration"),
    ("J008", "Mortgage Loan Originator", "Consumer and Business Lending", "Originate residential mortgages: pre-qualify borrowers, explain rate and program options, collect documentation and manage the application through closing.", "Mortgage products; NMLS registration; borrower counselling; pipeline management"),
    ("J009", "Loan Processor", "Consumer and Business Lending", "Prepare loan files for underwriting: verify application data, order appraisals and credit reports, check documentation for completeness and keep applicants informed of status.", "Loan documentation; data verification; regulatory disclosures"),
    ("J010", "Credit Analyst", "Consumer and Business Lending", "Analyze financial statements, cash flow and credit history of business borrowers, write credit memos and recommend approval terms to lending committees.", "Financial statement analysis; credit memo writing; risk rating"),
    ("J011", "Credit Counselor", "Consumer and Business Lending", "Work with customers in financial hardship: review budgets and debts, explain repayment and modification options, and set up payment plans.", "Budget analysis; hardship programs; empathetic communication"),
    ("J012", "Financial Advisor", "Wealth Management", "Advise individual clients on investments, retirement, insurance and estate planning. Interview clients to gather financial information, assess their financial status, build financial plans, recommend investments and implement decisions, and review plans annually.", "Series 7 and Series 66; financial planning; investment recommendations; client acquisition"),
    ("J013", "Associate Financial Advisor", "Wealth Management", "Support senior advisors: prepare financial plans and proposals, gather client financial information, monitor portfolios and handle client service requests while building toward an independent book.", "Series 7 and Series 66; planning software; client service"),
    ("J014", "Investment Representative", "Wealth Management", "Take and execute securities orders for self-directed clients, explain products and market conditions, and refer clients who want advice to a financial advisor.", "Series 7 and Series 63; order handling; market knowledge"),
    ("J015", "Insurance Agent", "Wealth Management", "Sell life, annuity and long-term-care products to bank customers, interview clients about coverage needs and coordinate with advisors on planning cases.", "Life and health license; needs analysis; annuity products"),
    ("J016", "Branch Manager", "Retail Branch Network", "Run a branch: lead bankers and tellers, own the branch's deposit and loan goals, resolve customer escalations, approve exceptions and maintain operational controls.", "People leadership; sales management; operational compliance"),
    ("J017", "Financial Analyst", "Finance", "Build budgets, forecasts and variance analysis for business lines, prepare monthly management reports and analyze profitability.", "Financial modelling; variance analysis; reporting"),
    ("J018", "Treasury Analyst", "Finance", "Monitor daily liquidity, forecast cash positions, execute funding and investment transactions for the bank's own portfolio and report on interest-rate risk.", "Liquidity management; cash forecasting; rate risk"),
    ("J019", "Compliance Analyst", "Risk and Compliance", "Monitor transactions and processes for regulatory compliance, investigate alerts, document findings and support examinations.", "Regulatory knowledge; investigation; documentation"),
    ("J020", "Software Engineer", "Technology", "Design, build and maintain the bank's digital banking and internal applications, write tests and participate in code review and on-call.", "Java or Python; APIs; testing; cloud"),
    ("J021", "Financial Manager", "Wealth Management", "Lead wealth operations: plan and direct the unit's financial activities, oversee advisors' compliance with policy, review financial reports and manage the unit's budget.", "Leadership; financial oversight; regulatory knowledge"),
    ("J022", "Wealth Client Service Associate", "Wealth Management", "Handle service requests for advisory clients: account opening paperwork, money movement, document preparation and scheduling of reviews.", "Client service; account documentation; CRM"),
]
FAMILIES = {"Retail Branch Network": "F01", "Contact Center": "F02", "Consumer and Business Lending": "F03", "Wealth Management": "F04", "Finance": "F05", "Risk and Compliance": "F06", "Technology": "F07"}
ORG_UNITS = [("OU100", "Harbor Line Bank", "", ""), ("OU110", "Retail Banking", "OU100", "Harbor Line Bank"), ("OU120", "Lending", "OU100", "Harbor Line Bank"), ("OU130", "Wealth Management", "OU100", "Harbor Line Bank"), ("OU140", "Finance", "OU100", "Harbor Line Bank"), ("OU150", "Risk and Compliance", "OU100", "Harbor Line Bank"), ("OU160", "Technology", "OU100", "Harbor Line Bank")]
JOB_OU = {"Retail Branch Network": "OU110", "Contact Center": "OU110", "Consumer and Business Lending": "OU120", "Wealth Management": "OU130", "Finance": "OU140", "Risk and Compliance": "OU150", "Technology": "OU160"}

HEADCOUNT = {"J001": 170, "J002": 40, "J003": 70, "J004": 30, "J005": 20, "J006": 50, "J007": 40, "J008": 20, "J009": 20, "J010": 15, "J011": 10, "J012": 12, "J013": 10, "J014": 20, "J015": 12, "J016": 15, "J017": 10, "J018": 5, "J019": 8, "J020": 8, "J021": 3, "J022": 12}
# plausible prior jobs for each current job: (prior job, probability)
PRIORS = {
    "J002": [("J001", 0.9)], "J003": [("J001", 0.6), ("J005", 0.2)], "J004": [("J003", 0.7), ("J001", 0.3)], "J005": [("J001", 0.5)],
    "J006": [("J001", 0.2)], "J007": [("J003", 0.4), ("J009", 0.3), ("J001", 0.2)], "J008": [("J007", 0.4), ("J003", 0.3)], "J009": [("J001", 0.3), ("J006", 0.2)],
    "J010": [("J009", 0.3), ("J017", 0.2)], "J011": [("J006", 0.4), ("J001", 0.3)], "J012": [("J013", 0.5), ("J014", 0.3)], "J013": [("J022", 0.4), ("J003", 0.3)],
    "J014": [("J022", 0.3), ("J003", 0.3)], "J015": [("J003", 0.4)], "J016": [("J004", 0.4), ("J003", 0.4), ("J002", 0.2)], "J017": [], "J018": [("J017", 0.3)],
    "J019": [("J009", 0.2)], "J020": [], "J021": [("J012", 0.6)], "J022": [("J001", 0.3), ("J006", 0.3)],
}
COURSES = [
    ("C01", "Introduction to Investment Products", "Learning platform", "Covers mutual funds, ETFs, annuities and managed accounts, how to recommend investments to clients based on goals and risk tolerance, and how to educate clients on financial planning topics such as diversification.", 6),
    ("C02", "Financial Planning Fundamentals", "Learning platform", "How to assess the financial status of clients from a full picture of income, assets and debts, interpret financial information for clients in plain language, and advise clients on financial matters within policy.", 12),
    ("C03", "SIE Exam Preparation", "Vendor", "Prepares for the Securities Industry Essentials exam: markets, products, regulation, and how to analyze market conditions or trends that affect client portfolios.", 30),
    ("C04", "Series 7 Exam Preparation", "Vendor", "Prepares for the General Securities Representative exam, including suitability and how to recommend investments to clients.", 80),
    ("C05", "Series 66 Exam Preparation", "Vendor", "Prepares for the Uniform Combined State Law exam, including the fiduciary duty to advise clients on financial matters in their interest.", 50),
    ("C06", "Client Discovery Conversations", "Learning platform", "Practice interviewing clients to gather financial information, uncover goals, and develop business relationships that lead to referrals.", 4),
    ("C07", "Retirement and Tax-Aware Planning", "Learning platform", "Identify strategic investment opportunities within retirement accounts, and educate clients on financial planning topics such as required distributions and Roth conversions.", 8),
    ("C08", "Teller Operations and Cash Controls", "Learning platform", "Cash handling, dual control, counterfeit detection and end-of-day balancing.", 8),
    ("C09", "Consumer Lending Basics", "Learning platform", "Loan products, how to compute debt repayment schedules, and the application process.", 6),
    ("C10", "Anti-Money-Laundering Annual Training", "Compliance", "Annual regulatory training on suspicious activity, reporting and record keeping.", 2),
    ("C11", "Wealth Platform Onboarding", "Learning platform", "Using the advisory platform to implement financial decisions in client accounts and prepare financial documents and reports for client reviews.", 5),
    ("C12", "Branch Leadership Essentials", "Learning platform", "Coaching, scheduling, goal setting and handling customer escalations as a branch leader.", 10),
]
# Course tags: which O*NET work activities each course teaches, with the quote from the description that supports it.
# Typed by a reviewer for this sample (v1). In a real engagement a model proposes, code checks the quote, a person approves.
COURSE_TAGS = [
    ("C01", "4.A.4.b.6.k.2", "recommend investments to clients"), ("C01", "4.A.4.a.1.d.1", "educate clients on financial planning topics"),
    ("C02", "4.A.2.a.1.i.2", "assess the financial status of clients"), ("C02", "4.A.4.a.1.d.2", "interpret financial information for clients"), ("C02", "4.A.4.b.6.k.3", "advise clients on financial matters"),
    ("C03", "4.A.2.a.4.b.4", "analyze market conditions or trends"),
    ("C04", "4.A.4.b.6.k.2", "recommend investments to clients"),
    ("C05", "4.A.4.b.6.k.3", "advise clients on financial matters"),
    ("C06", "4.A.1.a.1.w.3", "interviewing clients to gather financial information"), ("C06", "4.A.4.a.4.a.2", "develop business relationships"),
    ("C07", "4.A.1.b.1.b.4", "identify strategic investment opportunities"), ("C07", "4.A.4.a.1.d.1", "educate clients on financial planning topics"),
    ("C09", "4.A.1.b.3.c.4", "compute debt repayment schedules"),
    ("C11", "4.A.2.b.1.i.5", "implement financial decisions"), ("C11", "4.A.3.b.6.a.2", "prepare financial documents and reports"),
]
CERTS = {"SIE": "Securities Industry Essentials exam (FINRA)", "Series 7": "General Securities Representative license (FINRA)", "Series 66": "Uniform Combined State Law license (NASAA)", "Series 63": "Uniform Securities Agent State Law license (NASAA)", "Series 6": "Investment Company and Variable Contracts license (FINRA)", "NMLS": "Nationwide Multistate Licensing System registration", "Life and Health": "State life and health insurance license"}
# probability of holding each certificate by current job
CERT_BY_JOB = {
    "J012": {"SIE": 1.0, "Series 7": 1.0, "Series 66": 1.0}, "J013": {"SIE": 1.0, "Series 7": 0.9, "Series 66": 0.8}, "J014": {"SIE": 1.0, "Series 7": 1.0, "Series 63": 0.9, "Series 66": 0.35},
    "J015": {"Life and Health": 1.0, "SIE": 0.3, "Series 6": 0.5}, "J004": {"SIE": 0.5, "Series 6": 0.3, "Series 63": 0.2, "Series 66": 0.1}, "J003": {"SIE": 0.2, "Series 6": 0.1},
    "J007": {"NMLS": 1.0}, "J008": {"NMLS": 1.0}, "J021": {"Series 7": 0.9, "Series 66": 0.9, "SIE": 0.9}, "J022": {"SIE": 0.4, "Series 7": 0.15}, "J016": {"SIE": 0.2},
}
COURSES_BY_JOB = {  # courses people in each job tend to have finished, with probability
    "J001": {"C08": 0.95, "C10": 1.0}, "J002": {"C08": 1.0, "C10": 1.0, "C12": 0.5}, "J003": {"C10": 1.0, "C01": 0.5, "C06": 0.5, "C02": 0.25, "C09": 0.4},
    "J004": {"C10": 1.0, "C01": 0.7, "C02": 0.6, "C06": 0.7, "C07": 0.3}, "J005": {"C10": 1.0, "C06": 0.3}, "J006": {"C10": 1.0}, "J007": {"C10": 1.0, "C09": 0.9, "C06": 0.3, "C02": 0.2},
    "J008": {"C10": 1.0, "C09": 0.9}, "J009": {"C10": 1.0, "C09": 0.7}, "J010": {"C10": 1.0, "C09": 0.5}, "J011": {"C10": 1.0, "C02": 0.5, "C09": 0.4},
    "J012": {"C10": 1.0, "C01": 0.9, "C02": 0.9, "C04": 0.8, "C05": 0.8, "C06": 0.7, "C07": 0.7, "C11": 0.9}, "J013": {"C10": 1.0, "C01": 0.8, "C02": 0.8, "C03": 0.6, "C04": 0.6, "C05": 0.5, "C06": 0.5, "C11": 0.8},
    "J014": {"C10": 1.0, "C03": 0.8, "C04": 0.8, "C01": 0.6, "C05": 0.2, "C11": 0.3}, "J015": {"C10": 1.0, "C01": 0.5, "C06": 0.4}, "J016": {"C10": 1.0, "C12": 0.9, "C01": 0.3},
    "J017": {"C10": 1.0}, "J018": {"C10": 1.0}, "J019": {"C10": 1.0}, "J020": {"C10": 0.9}, "J021": {"C10": 1.0, "C11": 0.8, "C12": 0.5, "C02": 0.6}, "J022": {"C10": 1.0, "C11": 0.8, "C06": 0.3, "C01": 0.3},
}
SETTINGS = {
    "bank": BANK, "target_job_id": "J012", "seats": 120, "months": 18, "place": "New York-Newark-Jersey City metro area",
    "licence_required": ["Series 7", "Series 66"], "licence_study_weeks": 12,
    "cost_external_hire_usd": 45000, "cost_training_per_person_usd": 9000, "cost_backfill_per_seat_usd": 2500, "near_depth": 10, "ready_min": 8, "release_cap_pct": 25, "study_hours_per_week": 5,
    "note": "Costs and the two settings are what the bank's HR lead types in. They are invented for this sample. The backfill cost is an optional per-seat allowance for refilling a vacated seat internally."
}


def _d(y, m, d=1):
    return dt.date(y, m, d).isoformat()


def generate(out_dir: str, seed: int = 31):
    rnd = random.Random(seed)
    os.makedirs(out_dir, exist_ok=True)
    jobs_rows = []
    for jid, title, fam, desc, req in JOBS:
        jobs_rows.append({"job_id": jid, "job_title": title, "job_description": desc, "skill_requirements": req, "job_hierarchy_level_1": BANK,
                          "job_hierarchy_level_2": fam, "job_hierarchy_level_2_ID": FAMILIES[fam], "job_hierarchy_level_2_description": f"{fam} job family", "active": "true"})
    jobs_by_id = {j[0]: j for j in JOBS}
    employees, history, learning, certs = [], [], [], []
    hid = lid = cid = 0
    n = 0
    for jid, count in HEADCOUNT.items():
        for _ in range(count):
            n += 1
            eid = f"E{n:05d}"
            fam = jobs_by_id[jid][2]
            employees.append({"employee_id": eid, "assigned_position": jid, "organisational_unit_id": JOB_OU[fam], "active": "true"})
            # internal work history: current job started 1-120 months ago; prior jobs before it
            cur_months = rnd.randint(1, 120)
            end = dt.date(2026, 12, 1)
            start = end - dt.timedelta(days=30 * cur_months)
            hid += 1
            history.append({"external_id": f"H{hid:06d}", "employee_id": eid, "job_id": jid, "start_date": start.isoformat(), "end_date": ""})
            prev_end = start
            for pj, p in PRIORS.get(jid, []):
                if rnd.random() < p:
                    months = rnd.randint(12, 72)
                    ps = prev_end - dt.timedelta(days=30 * months)
                    hid += 1
                    history.append({"external_id": f"H{hid:06d}", "employee_id": eid, "job_id": pj, "start_date": ps.isoformat(), "end_date": prev_end.isoformat()})
                    prev_end = ps
            for c, p in COURSES_BY_JOB.get(jid, {}).items():
                if rnd.random() < p:
                    lid += 1
                    learning.append({"external_id": f"L{lid:06d}", "employee_id": eid, "course_id": c, "timestamp": (end - dt.timedelta(days=rnd.randint(30, 900))).isoformat()})
            for c, p in CERT_BY_JOB.get(jid, {}).items():
                if rnd.random() < p:
                    cid += 1
                    certs.append({"external_id": f"X{cid:06d}", "employee_id": eid, "certification_name": c, "certificate_description": CERTS[c], "timestamp": (end - dt.timedelta(days=rnd.randint(60, 2500))).isoformat()})
    # requisitions: advisor hiring over the last 24 months plus a few others
    reqs, req_dates = [], []
    r = 0
    month = dt.date(2024, 12, 1)
    while month < dt.date(2026, 12, 1):
        for _ in range(rnd.choice([1, 1, 1, 2, 2, 0])):
            r += 1
            opened = month + dt.timedelta(days=rnd.randint(0, 27))
            ttf = rnd.randint(40, 120)
            filled = opened + dt.timedelta(days=ttf)
            inactive = filled <= dt.date(2026, 12, 1)
            reqs.append({"requisition_id": f"R{r:05d}", "job_id": "J012", "job_title": "Financial Advisor", "job_description": jobs_by_id["J012"][3], "job_requisition_inactive": "true" if inactive else "false"})
            req_dates.append({"requisition_id": f"R{r:05d}", "job_id": "J012", "opened": opened.isoformat(), "filled": filled.isoformat() if inactive else ""})
        month = (month.replace(day=1) + dt.timedelta(days=32)).replace(day=1)
    for jid in ["J001", "J003", "J007", "J020"]:
        r += 1
        reqs.append({"requisition_id": f"R{r:05d}", "job_id": jid, "job_title": jobs_by_id[jid][1], "job_description": jobs_by_id[jid][3], "job_requisition_inactive": "false"})
        req_dates.append({"requisition_id": f"R{r:05d}", "job_id": jid, "opened": "2026-11-15", "filled": ""})

    def write(name, rows, cols):
        with open(os.path.join(out_dir, name), "w", encoding="utf-8", newline="") as f:
            w = csv.DictWriter(f, fieldnames=cols, lineterminator="\r\n")
            w.writeheader(); w.writerows(rows)
    write(f"TechWolf_Job_Information_{TS}.csv", jobs_rows, ["job_id", "job_title", "job_description", "skill_requirements", "job_hierarchy_level_1", "job_hierarchy_level_2", "job_hierarchy_level_2_ID", "job_hierarchy_level_2_description", "active"])
    write(f"TechWolf_Job_Requisition_{TS}.csv", reqs, ["requisition_id", "job_id", "job_title", "job_description", "job_requisition_inactive"])
    write(f"TechWolf_Employee_Information_{TS}.csv", employees, ["employee_id", "assigned_position", "organisational_unit_id", "active"])
    write(f"TechWolf_Supervisory_Organization_{TS}.csv", [{"organisational_unit_id": a, "organisational_unit_name": b, "organisational_unit_active": "true", "parent_organisational_unit_id": c, "parent_organisational_unit_name": d} for a, b, c, d in ORG_UNITS],
          ["organisational_unit_id", "organisational_unit_name", "organisational_unit_active", "parent_organisational_unit_id", "parent_organisational_unit_name"])
    write(f"TechWolf_Internal_Work_History_{TS}.csv", history, ["external_id", "employee_id", "job_id", "start_date", "end_date"])
    write(f"TechWolf_Course_Information_{TS}.csv", [{"course_id": a, "course_title": b, "source": c, "course_description": d, "course_active": "true", "course_duration": f"{e}h"} for a, b, c, d, e in COURSES],
          ["course_id", "course_title", "source", "course_description", "course_active", "course_duration"])
    write(f"TechWolf_Learning_History_{TS}.csv", learning, ["external_id", "employee_id", "course_id", "timestamp"])
    write(f"TechWolf_Certification_{TS}.csv", certs, ["external_id", "employee_id", "certification_name", "certificate_description", "timestamp"])
    write("bank_requisition_dates.csv", req_dates, ["requisition_id", "job_id", "opened", "filled"])
    write("course_activity_tags.csv", [{"course_id": a, "dwa_id": b, "quote": c, "approved_by": "reviewer (sample)"} for a, b, c in COURSE_TAGS], ["course_id", "dwa_id", "quote", "approved_by"])
    with open(os.path.join(out_dir, "bank_settings.json"), "w", encoding="utf-8") as f:
        json.dump(SETTINGS, f, indent=2)
    # The reviewer's link table is a person's decision, not generated: carry the checked-in one into any new drop.
    keep = os.path.join(os.path.dirname(os.path.dirname(__file__)), "data", "sample_bank")
    for fn in ("job_links_reviewed.csv", "job_link_suggestions.json"):
        src, dst = os.path.join(keep, fn), os.path.join(out_dir, fn)
        if os.path.exists(src) and os.path.abspath(src) != os.path.abspath(dst):
            shutil.copyfile(src, dst)
    return {"employees": len(employees), "history": len(history), "learning": len(learning), "certs": len(certs), "requisitions": len(reqs)}


def plant_mistakes(good_dir: str, bad_dir: str):
    """Copy the good files and plant five mistakes the door check must catch. Documented in PLANTED.md."""
    import shutil
    if os.path.exists(bad_dir):
        shutil.rmtree(bad_dir)
    shutil.copytree(good_dir, bad_dir)

    def edit(name, fn):
        p = os.path.join(bad_dir, name)
        with open(p, encoding="utf-8", newline="") as f:
            rows = list(csv.DictReader(f)); cols = rows[0].keys()
        rows = fn(rows)
        with open(p, "w", encoding="utf-8", newline="") as f:
            w = csv.DictWriter(f, fieldnames=list(cols), lineterminator="\r\n"); w.writeheader(); w.writerows(rows)

    def m1(rows):  # duplicate primary key
        rows.append(dict(rows[2])); return rows
    def m2(rows):  # placeholder instead of blank
        rows[5]["job_description"] = r"\N"; return rows
    def m3(rows):  # foreign key to a job that does not exist
        rows[10]["assigned_position"] = "J099"; return rows
    def m4(rows):  # value over the 255-character limit
        rows[0]["job_title"] = rows[0]["job_title"] + " " + ("(temporary title pending reorganisation) " * 8); return rows
    def m5(rows):  # end date before start date
        rows[7]["end_date"] = "2010-01-01"; return rows
    edit(f"TechWolf_Job_Information_{TS}.csv", lambda r: m4(m2(m1(r))))
    edit(f"TechWolf_Employee_Information_{TS}.csv", m3)
    edit(f"TechWolf_Internal_Work_History_{TS}.csv", m5)
    with open(os.path.join(bad_dir, "PLANTED.md"), "w", encoding="utf-8") as f:
        f.write("# Five planted mistakes\n\nThe door check must reject this delivery with at least these five findings:\n\n"
                "1. Job Information: a duplicated `job_id` (row copied).\n2. Job Information: `\\N` placeholder in `job_description` instead of a blank.\n"
                "3. Employee Information: `assigned_position` = J099, which is not in Job Information.\n4. Job Information: a `job_title` longer than 255 characters.\n"
                "5. Internal Work History: an `end_date` before its `start_date`.\n")


if __name__ == "__main__":
    import sys
    root = os.path.join(os.path.dirname(os.path.dirname(__file__)), "data")
    good, bad = os.path.join(root, "sample_bank"), os.path.join(root, "sample_bank_broken")
    print(generate(good)); plant_mistakes(good, bad); print("planted 5 mistakes in", bad)
