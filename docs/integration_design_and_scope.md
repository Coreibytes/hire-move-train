# Integration design and scope draft: file route for a bank on Oracle

## Design

```
Oracle HCM ──nightly export──┐
Learning platform ───────────┤  CSV in TechWolf's published formats
Licensing (Compliance) ──────┼──▶ bank S3 drop ──▶ door check ──▶ TechWolf file-based integration
ATS (requisitions) ──────────┘        (fails stop here; a report goes back to the bank's data owner)
                                                          │
                                       skill profiles per ID and per job ◀───┘
                                                          │
                              HR lead's question ──▶ decision run (code) ──▶ answer page + PDF report
                                                          │
                                               HR lead approves ──▶ shortlist file (HR), course assignments (learning)
```

- **Direction.** Data in by files; results out by files to the two systems the bank already uses. No new portal for employees or managers.
- **Formats.** Exactly the columns on developers.techwolf.ai for Job Information, Job Requisition, Employee Information, Supervisory Organization, Internal Work History, Course Information, Learning History and Certification. File names carry the timestamp pattern. RFC 4180 CSV, UTF-8, header row.
- **The door check** runs on every drop against the data checklist (duplicate IDs, placeholders, max lengths, foreign keys, one history record per employee and job, dates). A failed drop never reaches TechWolf; the finding list goes to the bank's data owner with file, row and rule.
- **Identity.** Employee IDs are Oracle person numbers, the same ID in every file (checklist rule 13). No names leave the bank.
- **Refresh.** Nightly for HR and learning files; weekly for licences; requisitions daily. First delivery to the staging path, then production once the checklist passes.
- **What a person confirms.** Each bank job's link to a standard occupation (this practice model) or each job's validated skills (the product); each course's tags; the HR lead's settings; the final plan.
- **Three questions I would put to TechWolf before signing the design** (the specification is silent): date format for `start_date`, `end_date`, `timestamp`; whether `end_date` may be blank for the current assignment; whether `course_duration` has a unit convention.

## Scope draft (for the statement of work)

| Item | In scope | Out of scope |
| --- | --- | --- |
| Entities | 12,000 active employees as IDs, ~400 jobs, ~1,200 courses, licences, open requisitions | Contractors, terminated employees, customer data |
| Sources | Oracle HCM export, learning platform export, licensing export, ATS export | Core banking, CRM, call recordings (phase 2 work data) |
| Integration | File route to S3, door check, nightly refresh, staging then production | Real-time API integration; a custom Oracle connector |
| Deliverables | Door-check report per drop; link review table signed by the HR lead; answer page; PDF report; shortlist and course-assignment files on approval | Changes to Oracle, the learning platform or the ATS |
| People | Bank: HR lead (decisions), HR technology (exports), Compliance (licence file), Legal (automated-decision review). Vendor: solutions consultant to signed scope, then professional services | – |
| Timeline | Week 1 systems map and sample export; week 2 door check passes on staging; week 3 link review signed; week 4 first run and report; week 5 approval and files back | – |
| Acceptance | Door check passes on a full export; every number on the page opens to its rows; the sample question returns the same numbers on rerun; the HR lead signs the link table and the plan | – |
| Assumptions | Oracle can export the eight files nightly; Compliance provides the licence file; the bank's legal review of NYC Local Law 144 runs in parallel | – |
| Risks | Licence file incomplete (run flags, does not verify); job titles ambiguous (the link review exists for this); export fails the door check at first (expected; one week allowed) | – |

Handover to professional services: this document, the signed link table, the door-check findings history and the bank's settings, so nothing is lost at handover.
