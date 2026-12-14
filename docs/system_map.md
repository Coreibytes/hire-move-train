# System map: Harbor Line Bank (invented)

One page. Where each file in the delivery comes from, who owns it, and what the engagement needs from it. The bank has about 12,000 employees; the sample delivery carries 600 IDs from one region.

| System (owner) | What it holds | What TechWolf needs | Route | File in this delivery |
| --- | --- | --- | --- | --- |
| Oracle HCM (HR Technology) | Positions, job catalogue, org units, assignments, internal moves | Jobs, employees as IDs, org units, internal work history | File route. TechWolf has standard connectors for Workday, SAP SuccessFactors and Cornerstone; none listed for Oracle, so the bank exports CSVs in TechWolf's published formats to the S3 drop | TechWolf_Job_Information, TechWolf_Employee_Information, TechWolf_Supervisory_Organization, TechWolf_Internal_Work_History |
| Learning platform (L&D) | Course catalogue, completions, durations | Courses and completions | File route (nightly export) | TechWolf_Course_Information, TechWolf_Learning_History |
| Licensing and registration (Compliance / broker-dealer) | FINRA and state licences, exam dates, registrations | Certificates per employee | File route; the one file that needs Compliance sign-off | TechWolf_Certification |
| Applicant tracking (Talent Acquisition) | Requisitions, opened and filled dates, source of hire | Vacancies for Skill Demand; dates for the hiring pace | File route for vacancies; the dates are a bank-side extract used only by this run | TechWolf_Job_Requisition, bank_requisition_dates.csv (bank's own) |
| Public: O*NET 31.0 (US Dept. of Labor) | Occupations, related occupations, work activities, tasks | Stand-in for skill and task context in this practice model | Downloaded once, version pinned | data/onet/ |
| Public: BLS OOH | Pay, outlook, openings by occupation | Stand-in for Market Intelligence | Collected by hand, dated | data/bls/ooh_outlook.csv |
| Not in scope (and why) | Core banking, CRM, call recordings | Would be *work data* for skill inference in a real rollout | Phase 2; needs a data-protection review first | – |

What leaves the bank: IDs, job codes, course codes, licence names and dates. No names, no pay, no performance ratings, no customer data. Employee Baseline has four columns and none is a name, which is what makes the file route defensible to the bank's privacy office.

What comes back: skill profiles per employee ID and per job (in a real rollout, by skill-sync connector or API); for this engagement, a shortlist file for HR and a course-assignment file for the learning platform, both released only after the HR lead approves.

Open questions for the bank's data team (first meeting):

1. Is Oracle the system of record for internal moves, or does the ATS hold internal requisitions too? Double counting changes the hiring pace.
2. Does the licensing file include registrations with the bank's broker-dealer, or only exam passes? The run can only flag what the file holds.
3. Which org units are in scope for the first delivery, and are opted-out or terminated employees already filtered at the source (checklist rule 11)?
4. Course completions: does the platform export a completion date, or only an enrolment date? The run treats the timestamp as completion.
