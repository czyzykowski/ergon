# Track time

ergon times work locally and logs it to Jira: `start` opens an Interval in this machine's Ledger, `stop` posts it as a Worklog, `status` shows what is open. `log` posts a duration directly, `worklogs` reads a day back, `unlog` removes a Worklog.

## Sub-features

- `start` opens an Interval and prints `Started KEY: Summary`; starting it again is a no-op success.
- `stop` posts the Interval as a Worklog and prints its id; under a minute it is discarded.
- `stop-at` ends the Interval at `--at HH:MM`.
- `status` lists open Intervals and today's total, human and `--json`.
- `log` posts a duration as a Worklog.
- `worklogs` lists a day's Worklogs; `unlog` removes one.

## How to get to it (user POV)

- `ergon start SCRUM-1`, later `ergon stop SCRUM-1`.
- `ergon status [--json]`.
- `ergon log SCRUM-1 15m`, `ergon worklogs [--date YYYY-MM-DD] [--json]`, `ergon unlog SCRUM-1 <id>`.

## Driving it with ergon-verify

Preconditions:

- Baseline fixtures; no open Interval in the run (`doctor` reports the count).

- **Start.** Run `$V run $RUN -- start SCRUM-1`. Exit 0, `Started SCRUM-1: Task 1`; a file appears in the run's `home/.config/ergon/timers/`.
- **Status.** Run `$V run $RUN -- status --json`. `intervals` holds SCRUM-1.
- **Short stop.** Run `$V run $RUN -- stop SCRUM-1` at once. Exit 0, `SCRUM-1 ran under a minute; not logged`; the timer file is gone.
- **Logged stop.** Start again, let more than a minute pass (a background `sleep 70`), then stop. Stdout `Logged 1m on SCRUM-1 (<id>)`.
- **Log directly.** Run `$V run $RUN -- log SCRUM-1 15m`. Stdout `Logged 15m on SCRUM-1 (<id>)`.
- **Read back.** Run `$V run $RUN -- worklogs --json`. Records for each id above on `SCRUM-1`.
- **Second view.** `$V jira $RUN GET /rest/api/3/issue/SCRUM-1/worklog` lists the same ids with matching `timeSpentSeconds`.
- **Restore.** `$V run $RUN -- unlog SCRUM-1 <id>` for each id; `worklogs --json` no longer lists them.

## Gotchas

- `stop --at` must be after the start and not in the future, so it cannot be exercised on an Interval started seconds ago.
- An Interval is local to the run's HOME: `cleanup` discards open ones, and a second run cannot see the first's.
- Worklogs on the site are shared with past runs; match by id, never by count.
