"""A delivery that fails the door check must block the calculation and say how to fix each finding."""
import shutil, subprocess, pathlib, pytest
from hmt import pipeline

ROOT = pathlib.Path(__file__).resolve().parents[1]

def test_clean_delivery_runs():
    r = pipeline.run_delivery(str(ROOT / "data" / "sample_bank"))
    assert r["sentence"].startswith("Move 2, train 63, hire 22")

def test_broken_delivery_is_blocked_with_actions():
    with pytest.raises(pipeline.DeliveryRejected) as e:
        pipeline.run_delivery(str(ROOT / "data" / "sample_bank_broken"))
    assert len(e.value.findings) == 5
    assert all(f["action"] for f in e.value.findings)

@pytest.mark.skipif(shutil.which('pdftotext') is None, reason='pdftotext not installed')
def test_pdf_report_has_the_answer_sentence():
    pdf = ROOT / "site" / "Hire_Move_Train_Report.pdf"
    assert pdf.exists()
    text = subprocess.run(["pdftotext", str(pdf), "-"], capture_output=True, text=True).stdout
    assert "Move 2, train 63, hire 22, and 33 seats stay empty at the deadline." in " ".join(text.split())


import shutil, tempfile
from hmt import bank, door_check, context, decision, report


def _clean(tmp):
    d = pathlib.Path(tmp) / "clean"
    bank.generate(str(d))
    return d


def _cert(d):
    return next(d.glob("TechWolf_Certification_*.csv"))


def test_generated_bank_matches_the_checked_in_settings():
    with tempfile.TemporaryDirectory() as tmp:
        d = _clean(tmp)
        import json
        mine = json.loads((d / "bank_settings.json").read_text())
        kept = json.loads((ROOT / "data" / "sample_bank" / "bank_settings.json").read_text())
        assert mine["cost_backfill_per_seat_usd"] == 2500 and mine == kept


@pytest.mark.parametrize("case", ["missing", "duplicate", "empty", "extra cell"])
def test_bad_certificate_files_give_structured_findings(case):
    with tempfile.TemporaryDirectory() as tmp:
        d = _clean(tmp); p = _cert(d)
        if case == "missing":
            p.unlink()
        elif case == "duplicate":
            shutil.copyfile(p, p.with_name(p.stem[:-6] + "130001.csv"))
        elif case == "empty":
            p.write_text("")
        else:
            lines = p.read_text().splitlines(); lines[1] += ",extra"; p.write_text("\n".join(lines) + "\n")
        res = door_check.check_delivery(str(d))
        assert not res["passed"] and res["findings"]
        assert all(f["rule"] and f["message"] and f["action"] for f in res["findings"])


def test_a_rejected_delivery_never_reaches_context_or_decision(monkeypatch):
    calls = {"build": 0, "run": 0}
    monkeypatch.setattr(context, "build", lambda *a, **k: calls.__setitem__("build", calls["build"] + 1))
    monkeypatch.setattr(decision, "run", lambda *a, **k: calls.__setitem__("run", calls["run"] + 1))
    with tempfile.TemporaryDirectory() as tmp:
        d = _clean(tmp)
        job = next(d.glob("TechWolf_Job_Requisition_*.csv"))
        lines = job.read_text().splitlines()
        lines[1] = lines[1].replace(lines[1].split(",")[3], r"\N", 1) if len(lines[1].split(",")) > 3 else lines[1]
        job.write_text("\n".join(lines) + "\n")
        with pytest.raises(pipeline.DeliveryRejected):
            report.build_data(str(d))
        with pytest.raises(pipeline.DeliveryRejected):
            pipeline.run_delivery(str(d))
    assert calls == {"build": 0, "run": 0}
