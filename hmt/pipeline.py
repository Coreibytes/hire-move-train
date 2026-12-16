"""One entry point from a delivery folder to an answer. The door check runs first; a delivery that fails it
never reaches the tables, so no number is produced from bad data."""
from __future__ import annotations
from . import context, decision, door_check, onet


class DeliveryRejected(Exception):
    """Raised when the door check finds anything. Carries the findings so the caller can show file, row, reason and fix."""
    def __init__(self, findings: list[dict]):
        self.findings = findings
        super().__init__(f"delivery rejected by the door check: {len(findings)} findings")


def run_delivery(folder: str, overrides: dict | None = None) -> dict:
    check = door_check.check_delivery(folder)
    if not check["passed"]:
        raise DeliveryRejected(check["findings"])
    ctx = context.build(folder)
    ctx["related_index"] = {c: {x["code"]: x["index"] for x in v} for c, v in onet.related().items()}
    return decision.run(ctx, overrides)
