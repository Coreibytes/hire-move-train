"""Loaders for the O*NET 31.0 database text files (CC BY 4.0, https://www.onetcenter.org/license_db.html).

Only the files the engagement needs are kept in data/onet/. Every loader returns plain dicts so the
evidence tables can point back to the source file and row.
"""
from __future__ import annotations
import csv, os, collections

ONET_DIR = os.path.join(os.path.dirname(os.path.dirname(__file__)), "data", "onet")
ONET_VERSION = "O*NET 31.0 (August 2026 release)"


def _rows(name):
    with open(os.path.join(ONET_DIR, name + ".txt"), encoding="utf-8", newline="") as f:
        for i, r in enumerate(csv.DictReader(f, delimiter="\t"), start=2):
            r["_row"] = i; r["_file"] = name + ".txt"
            yield r


def occupations() -> dict[str, dict]:
    """code -> {title, description}"""
    return {r["O*NET-SOC Code"]: {"code": r["O*NET-SOC Code"], "title": r["Title"], "description": r["Description"], "_row": r["_row"]}
            for r in _rows("Occupation Data")}


def related() -> dict[str, list[dict]]:
    """code -> ordered list of {code, tier, index} (O*NET's expert-reviewed related occupations, 20 per code)."""
    out = collections.defaultdict(list)
    for r in _rows("Related Occupations"):
        out[r["O*NET-SOC Code"]].append({"code": r["Related O*NET-SOC Code"], "tier": r["Relatedness Tier"],
                                         "index": int(r["Index"]), "_row": r["_row"]})
    for k in out:
        out[k].sort(key=lambda x: x["index"])
    return dict(out)


def dwa_names() -> dict[str, dict]:
    """DWA id -> {name, iwa, gwa}"""
    return {r["DWA Element ID"]: {"name": r["DWA Element Name"], "iwa": r["IWA Element ID"], "gwa": r["GWA Element ID"]}
            for r in _rows("GWAs to IWAs to DWAs")}


def occupation_dwas() -> dict[str, dict[str, list[int]]]:
    """code -> {dwa_id: [source rows]} from Tasks to DWAs."""
    out = collections.defaultdict(lambda: collections.defaultdict(list))
    for r in _rows("Tasks to DWAs"):
        out[r["O*NET-SOC Code"]][r["DWA Element ID"]].append(r["_row"])
    return {k: dict(v) for k, v in out.items()}


def tasks() -> dict[str, list[dict]]:
    out = collections.defaultdict(list)
    for r in _rows("Task Statements"):
        out[r["O*NET-SOC Code"]].append({"task_id": r["Task ID"], "task": r["Task"], "type": r["Task Type"], "_row": r["_row"]})
    return dict(out)


def reported_titles() -> list[tuple[str, str, int]]:
    """[(title, code, row)] from Sample of Reported Titles."""
    return [(r["Reported Job Title"], r["O*NET-SOC Code"], r["_row"]) for r in _rows("Sample of Reported Titles")]


def job_zones() -> dict[str, int]:
    return {r["O*NET-SOC Code"]: int(r["Job Zone"]) for r in _rows("Job Zones")}
