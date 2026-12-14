# Five planted mistakes

The door check must reject this delivery with at least these five findings:

1. Job Information: a duplicated `job_id` (row copied).
2. Job Information: `\N` placeholder in `job_description` instead of a blank.
3. Employee Information: `assigned_position` = J099, which is not in Job Information.
4. Job Information: a `job_title` longer than 255 characters.
5. Internal Work History: an `end_date` before its `start_date`.
