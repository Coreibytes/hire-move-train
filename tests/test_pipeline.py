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
