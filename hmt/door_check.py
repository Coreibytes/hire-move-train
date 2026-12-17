"""The door check: every delivery is validated against TechWolf's published file specifications and data checklist
before any row reaches the tables. A delivery that fails stops here.

Rules come from developers.techwolf.ai (jobs, employees, courses specifications; data checklist). Where the
spec is silent (date format, encoding) the assumption is stated in ASSUMPTIONS below and shown on the evidence page.
"""
from __future__ import annotations
import csv, glob, os, re, datetime as dt, json

PLACEHOLDERS = {r"\N", "NULL", "null", "N/A", "n/a", "NA", "None", "-", "--"}
ASSUMPTIONS = [
    "Dates are ISO 8601 (YYYY-MM-DD). The specification gives no date format; confirm with TechWolf.",
    "Files are UTF-8 with a header row, RFC 4180 quoting (checklist rule 1).",
    "Internal Work History: end_date may be blank only for the employee's current assigned_position (the spec marks end_date required but asks for the current position too; confirm).",
]
SPECS = {
    "TechWolf_Job_Information": {"pk": "job_id", "required": ["job_id", "job_title"], "max": {"job_id": 100, "job_title": 255, "job_hierarchy_level_1": 255, "job_hierarchy_level_2": 255, "job_hierarchy_level_2_ID": 100},
                                 "columns": ["job_id", "job_title", "job_description", "skill_requirements", "job_hierarchy_level_1", "job_hierarchy_level_2", "job_hierarchy_level_2_ID", "job_hierarchy_level_2_description", "active"]},
    "TechWolf_Job_Requisition": {"pk": "requisition_id", "required": ["requisition_id", "job_title", "job_description"], "max": {"requisition_id": 100, "job_id": 100, "job_title": 255}, "fk": {"job_id": ("TechWolf_Job_Information", "job_id")},
                                 "columns": ["requisition_id", "job_id", "job_title", "job_description", "job_requisition_inactive"]},
    "TechWolf_Employee_Information": {"pk": "employee_id", "required": ["employee_id", "assigned_position", "organisational_unit_id"],
                                      "fk": {"assigned_position": ("TechWolf_Job_Information", "job_id"), "organisational_unit_id": ("TechWolf_Supervisory_Organization", "organisational_unit_id")},
                                      "columns": ["employee_id", "assigned_position", "organisational_unit_id", "active"]},
    "TechWolf_Supervisory_Organization": {"pk": "organisational_unit_id", "required": ["organisational_unit_id", "organisational_unit_name"],
                                          "columns": ["organisational_unit_id", "organisational_unit_name", "organisational_unit_active", "parent_organisational_unit_id", "parent_organisational_unit_name"]},
    "TechWolf_Internal_Work_History": {"pk": "external_id", "required": ["employee_id", "job_id", "start_date"], "dates": ["start_date", "end_date"],
                                       "fk": {"employee_id": ("TechWolf_Employee_Information", "employee_id"), "job_id": ("TechWolf_Job_Information", "job_id")},
                                       "columns": ["external_id", "employee_id", "job_id", "start_date", "end_date"]},
    "TechWolf_Course_Information": {"pk": "course_id", "required": ["course_id", "course_title", "course_description"], "max": {"course_id": 100, "course_title": 255, "source": 255},
                                    "columns": ["course_id", "course_title", "source", "course_description", "course_active", "course_duration"]},
    "TechWolf_Learning_History": {"pk": "external_id", "required": ["employee_id", "course_id"], "dates": ["timestamp"],
                                  "fk": {"employee_id": ("TechWolf_Employee_Information", "employee_id"), "course_id": ("TechWolf_Course_Information", "course_id")},
                                  "columns": ["external_id", "employee_id", "course_id", "timestamp"]},
    "TechWolf_Certification": {"pk": "external_id", "required": ["employee_id"], "dates": ["timestamp"], "either": [("certification_name", "certificate_description")],
                               "fk": {"employee_id": ("TechWolf_Employee_Information", "employee_id")},
                               "columns": ["external_id", "employee_id", "certification_name", "certificate_description", "timestamp"]},
}
ACTIONS = {
    "name": "Rename the file to TechWolf_<Kind>_yyyyMMdd_HHmmss.csv or remove it from the drop.",
    "required-file": "Add the missing file to the drop; the run cannot start without it.",
    "checklist-3": "Fix the header row so every column appears once and matches the specification.",
    "checklist-4": "Keep one internal work history record per employee and job; merge or remove the extra row.",
    "checklist-5": "Replace the placeholder with a blank value and resend.",
    "checklist-6": "Correct the dates so end_date is on or after start_date.",
    "checklist-7": "Shorten the value to the maximum length in the specification.",
    "checklist-9": "Make the identifier unique; remove the duplicate row or give it its own id.",
    "spec-required-column": "Add the required column to the file.",
    "spec-required-value": "Fill the required value for this row.",
    "spec-either": "Provide one of the two fields for this row.",
    "spec-foreign-key": "Add the referenced record to its file, or correct the id so it points to an existing one.",
    "assumption-date": "Resend the date as YYYY-MM-DD.",
    "ambiguous-file": "Send one file per kind. Remove or rename the extra copy so only the intended one is in the drop.",
    "empty-file": "Resend the file with its header row and data rows; an empty file cannot be read.",
    "checklist-field-count": "Fix the row so it has exactly one value per header column (check for stray commas or unquoted text).",
    "model-settings": "Correct bank_settings.json so every required setting is present and valid. These are needs of this model, not of TechWolf's specification.",
    "model-link": "Add or correct the row in job_links_reviewed.csv so every job has a reviewed O*NET occupation code. This is a need of this model.",
    "model-course-duration": "Write course_duration as a number of hours, for example 40 or 40h. This model sums these to count course hours.",
    "model-columns": "Add the missing column to the file. This model reads it.",
    "model-required-file": "Add the missing file to the drop. This model reads it even where TechWolf's specification lists it as optional.",
}
# Files this model reads. TechWolf's published specification requires only the first three kinds; the rest are needs of this model.
VENDOR_REQUIRED = ("TechWolf_Job_Information", "TechWolf_Employee_Information", "TechWolf_Course_Information")
MODEL_KINDS = ("TechWolf_Job_Information", "TechWolf_Employee_Information", "TechWolf_Internal_Work_History", "TechWolf_Course_Information", "TechWolf_Learning_History", "TechWolf_Certification")
MODEL_FILES = ("bank_settings.json", "bank_requisition_dates.csv", "course_activity_tags.csv", "job_links_reviewed.csv")
NAME_RE = re.compile(r"^(TechWolf_[A-Za-z_]+?)_(\d{8}_\d{6})\.csv$")


def _parse_date(s):
    try:
        return dt.date.fromisoformat(s)
    except ValueError:
        return None


def manifest(folder: str) -> dict:
    """kind -> path for every kind that has exactly one well-named file. The one list both the checker and the loader use."""
    found = {}
    for path in sorted(glob.glob(os.path.join(folder, "TechWolf_*.csv"))):
        m = NAME_RE.match(os.path.basename(path))
        if m and m.group(1) in SPECS:
            found.setdefault(m.group(1), []).append(path)
    return {k: v[0] for k, v in found.items() if len(v) == 1}


SETTING_KEYS = ("bank", "target_job_id", "licence_required", "licence_study_weeks", "cost_external_hire_usd", "cost_training_per_person_usd",
                "cost_backfill_per_seat_usd", "near_depth", "ready_min", "release_cap_pct", "study_hours_per_week", "seats", "months")


def _model_checks(folder, rows_by_kind, findings):
    """Needs of this model, not of TechWolf's specification: the values it actually consumes must be usable before any table is built."""
    def add(file, row, rule, message):
        findings.append({"file": file, "row": row, "rule": rule, "message": message})
    jobs = rows_by_kind.get("TechWolf_Job_Information")
    job_ids = {r.get("job_id", "") for r in jobs[2]} if jobs else set()
    # settings
    sp = os.path.join(folder, "bank_settings.json")
    if os.path.exists(sp) and os.path.getsize(sp) > 0:
        try:
            st = json.load(open(sp, encoding="utf-8"))
        except ValueError as e:
            st = None; add("bank_settings.json", None, "model-settings", f"not valid JSON ({e})")
        if st is not None:
            if not isinstance(st, dict):
                add("bank_settings.json", None, "model-settings", "must be a JSON object")
            else:
                missing = [k for k in SETTING_KEYS if k not in st]
                if missing:
                    add("bank_settings.json", None, "model-settings", f"required settings missing: {missing}")
                from . import decision
                for msg in decision.validate({k: v for k, v in st.items() if k in decision.BOUNDS}, 99):
                    add("bank_settings.json", None, "model-settings", msg)
                lic = st.get("licence_required")
                if "licence_required" in st and not (isinstance(lic, list) and all(isinstance(x, str) for x in lic)):
                    add("bank_settings.json", None, "model-settings", "licence_required must be a list of licence names")
                if jobs and st.get("target_job_id") is not None and st.get("target_job_id") not in job_ids:
                    add("bank_settings.json", None, "model-settings", f"target_job_id {st.get('target_job_id')} is not a job in the jobs file")
    # reviewed links: every job needs one, and the code must exist in O*NET
    lp = os.path.join(folder, "job_links_reviewed.csv")
    if os.path.exists(lp) and os.path.getsize(lp) > 0 and jobs:
        with open(lp, encoding="utf-8", newline="") as f:
            reader = csv.DictReader(f); cols = reader.fieldnames or []; lrows = list(reader)
        need = [c for c in ("job_id", "onet_code") if c not in cols]
        if need:
            add("job_links_reviewed.csv", 1, "model-columns", f"columns missing: {need}")
        else:
            from . import onet
            known = set(onet.occupations())
            by = {}
            for i, r in enumerate(lrows, start=2):
                by[r["job_id"]] = r
                if (r["onet_code"] or "").strip() and r["onet_code"] not in known:
                    add("job_links_reviewed.csv", i, "model-link", f"{r['job_id']}: onet_code {r['onet_code']} is not an O*NET occupation")
            for j in sorted(job_ids):
                if j not in by:
                    add("job_links_reviewed.csv", None, "model-link", f"{j} has no reviewed link")
                elif not (by[j]["onet_code"] or "").strip():
                    add("job_links_reviewed.csv", None, "model-link", f"{j} has a blank onet_code")
    # course hours are summed
    ci = rows_by_kind.get("TechWolf_Course_Information")
    if ci and "course_duration" in ci[1]:
        for i, r in enumerate(ci[2], start=2):
            v = (r.get("course_duration") or "").strip()
            try:
                ok = float(v.rstrip("h")) >= 0
            except ValueError:
                ok = False
            if not ok:
                add(ci[0], i, "model-course-duration", f"course_duration {v!r} is not a number of hours")
    elif ci:
        add(ci[0], 1, "model-columns", "column course_duration is missing")
    # tags and requisition dates
    for fn, cols in (("course_activity_tags.csv", ("course_id", "dwa_id")), ("bank_requisition_dates.csv", ("requisition_id", "job_id", "opened", "filled"))):
        fp = os.path.join(folder, fn)
        if os.path.exists(fp) and os.path.getsize(fp) > 0:
            with open(fp, encoding="utf-8", newline="") as f:
                rd = csv.DictReader(f); got = rd.fieldnames or []; rr = list(rd)
            miss = [c for c in cols if c not in got]
            if miss:
                add(fn, 1, "model-columns", f"columns missing: {miss}")
            elif fn.startswith("bank_req"):
                for i, r in enumerate(rr, start=2):
                    for c in ("opened", "filled"):
                        v = (r[c] or "").strip()
                        if (c == "opened" or v) and _parse_date(v) is None:
                            add(fn, i, "model-columns", f"{c} {v!r} is not YYYY-MM-DD")


def check_delivery(folder: str) -> dict:
    """Returns {"passed": bool, "findings": [...], "files": {...}}. Findings carry file, row and rule."""
    findings, files = [], {}
    rows_by_kind = {}
    by_kind = {}
    for path in sorted(glob.glob(os.path.join(folder, "TechWolf_*.csv"))):
        name = os.path.basename(path)
        m = NAME_RE.match(name)
        if not m:
            findings.append({"file": name, "row": None, "rule": "name", "message": "file name does not follow TechWolf_<Kind>_[yyyy][MM][dd]_[HH][mm][ss].csv"}); continue
        kind = m.group(1)
        if kind not in SPECS:
            findings.append({"file": name, "row": None, "rule": "name", "message": f"unknown file kind {kind}"}); continue
        by_kind.setdefault(kind, []).append(path)
    for kind, paths in by_kind.items():
        if len(paths) > 1:
            findings.append({"file": ", ".join(os.path.basename(x) for x in paths), "row": None, "rule": "ambiguous-file", "message": f"{len(paths)} files for {kind}; the run cannot tell which is meant"}); continue
        path = paths[0]; name = os.path.basename(path)
        with open(path, encoding="utf-8", newline="") as f:
            reader = csv.reader(f)
            header = next(reader, None)
            if header is None:
                findings.append({"file": name, "row": None, "rule": "empty-file", "message": "file is empty (no header row)"}); continue
            raw = list(reader)
        rows = []
        for i, r in enumerate(raw, start=2):
            if len(r) != len(header):
                findings.append({"file": name, "row": i, "rule": "checklist-field-count", "message": f"{len(r)} values for {len(header)} header columns"})
            rows.append(dict(zip(header, r)))
        if not rows:
            findings.append({"file": name, "row": None, "rule": "empty-file", "message": "file has a header but no data rows"})
        files[kind] = {"file": name, "rows": len(rows)}
        rows_by_kind[kind] = (name, header, rows)
    for fn in MODEL_FILES:
        if not os.path.exists(os.path.join(folder, fn)):
            findings.append({"file": fn, "row": None, "rule": "model-required-file", "message": "required by this model, not by TechWolf's specification"})
        elif os.path.getsize(os.path.join(folder, fn)) == 0:
            findings.append({"file": fn, "row": None, "rule": "empty-file", "message": "file is empty"})
    for kind, spec in SPECS.items():
        if kind not in rows_by_kind:
            if kind not in by_kind:
                if kind in VENDOR_REQUIRED:
                    findings.append({"file": kind, "row": None, "rule": "required-file", "message": "required file missing (required by TechWolf's specification)"})
                elif kind in MODEL_KINDS:
                    findings.append({"file": kind, "row": None, "rule": "model-required-file", "message": "required by this model, not by TechWolf's specification"})
            continue
        name, header, rows = rows_by_kind[kind]
        if len(set(header)) != len(header):
            findings.append({"file": name, "row": 1, "rule": "checklist-3", "message": "duplicated column names"})
        unknown = [h for h in header if h not in spec["columns"]]
        if unknown:
            findings.append({"file": name, "row": 1, "rule": "checklist-3", "message": f"columns not in the specification: {unknown}"})
        missing = [c for c in spec["required"] if c not in header]
        if missing:
            findings.append({"file": name, "row": 1, "rule": "spec-required-column", "message": f"required columns missing: {missing}"})
        seen = set()
        for i, r in enumerate(rows, start=2):
            pk = r.get(spec["pk"], "")
            if pk:
                if pk in seen:
                    findings.append({"file": name, "row": i, "rule": "checklist-9", "message": f"duplicate {spec['pk']} {pk}"})
                seen.add(pk)
            for c in spec["required"]:
                if c in header and r.get(c, "").strip() == "":
                    findings.append({"file": name, "row": i, "rule": "spec-required-value", "message": f"{c} is blank"})
            for a, b in spec.get("either", []):
                if r.get(a, "").strip() == "" and r.get(b, "").strip() == "":
                    findings.append({"file": name, "row": i, "rule": "spec-either", "message": f"{a} and {b} are both blank"})
            for c, v in r.items():
                if v.strip() in PLACEHOLDERS:
                    findings.append({"file": name, "row": i, "rule": "checklist-5", "message": f"{c} holds placeholder {v!r} instead of a blank"})
            for c, lim in spec.get("max", {}).items():
                if len(r.get(c, "")) > lim:
                    findings.append({"file": name, "row": i, "rule": "checklist-7", "message": f"{c} is {len(r[c])} characters, limit {lim}"})
            for c in spec.get("dates", []):
                v = r.get(c, "").strip()
                if v and _parse_date(v) is None:
                    findings.append({"file": name, "row": i, "rule": "assumption-date", "message": f"{c} {v!r} is not YYYY-MM-DD"})
            if kind == "TechWolf_Internal_Work_History":
                s, e = _parse_date(r.get("start_date", "")), _parse_date(r.get("end_date", ""))
                if s and e and e < s:
                    findings.append({"file": name, "row": i, "rule": "checklist-6", "message": f"end_date {e} is before start_date {s}"})
        for col, (fkind, fcol) in spec.get("fk", {}).items():
            if fkind in rows_by_kind:
                valid = {x.get(fcol, "") for x in rows_by_kind[fkind][2]}
                for i, r in enumerate(rows, start=2):
                    v = r.get(col, "")
                    if v and v not in valid:
                        findings.append({"file": name, "row": i, "rule": "spec-foreign-key", "message": f"{col} {v} not found in {fkind}.{fcol}"})
        if kind == "TechWolf_Internal_Work_History":
            pairs = {}
            for i, r in enumerate(rows, start=2):
                k = (r.get("employee_id"), r.get("job_id"))
                if k in pairs:
                    findings.append({"file": name, "row": i, "rule": "checklist-4", "message": f"second record for employee {k[0]} and job {k[1]} (first at row {pairs[k]})"})
                pairs.setdefault(k, i)
    _model_checks(folder, rows_by_kind, findings)
    for f in findings:
        f["action"] = ACTIONS.get(f["rule"], "Correct the value and resend the file.")
    return {"passed": not findings, "findings": findings, "files": files, "assumptions": ASSUMPTIONS, "manifest": manifest(folder) if not findings else {}}


if __name__ == "__main__":
    import sys
    res = check_delivery(sys.argv[1])
    print(json.dumps({k: v for k, v in res.items() if k != "assumptions"}, indent=1)[:4000])
    sys.exit(0 if res["passed"] else 1)
