# ergon verification map

The maintained source for verifying ergon's user-facing behaviour. Read this index, then use the matching feature file as the recipe. The harness is `ergon-verify` (see [`../SKILL.md`](../SKILL.md)); below, `$V` is `.claude/skills/verify-ergon/scripts/ergon-verify` and `$RUN` the run id `setup` printed.

## Baseline preconditions

- A run made by `$V setup`, with `$V doctor $RUN` exiting 0.
- The run's config declares both projects; `SCRUM` is the default project.
- The free site holds project `SCRUM` (team-managed, board 1, no sprints, no Client SOW) with these fixture issues, all unassigned, all reported by the site's one account:
  - `SCRUM-1` Task "Task 1", To Do
  - `SCRUM-2` Story "Task 2", In Progress
  - `SCRUM-3` Task "Task 3", In Progress
  - `SCRUM-4` Subtask "Subtask 2.1", To Do, under SCRUM-2 (Jira returns no `parent` for it)
  - `SCRUM-5` Epic "Epic 1", To Do
  - `SCRUM-6` Task "Task 5", To Do, Parent SCRUM-5
- Project `ERG` (company-managed, scrum board 2) carries what SCRUM cannot: Client SOW field `customfield_10046` (options `Acme: Platform` 10020, `Acme: Marketing` 10021, `Globex: Support` 10022) and sprints `ERG Sprint 1` (id 4, active) and `ERG Sprint 2` (id 5, future). Fixtures, all To Do and unassigned:
  - `ERG-1` Epic "Platform epic", Client SOW `Acme: Platform`, no sprint
  - `ERG-2` Task "Sprint task", Parent ERG-1, Client SOW `Acme: Platform` (inherited), sprint 4
  - `ERG-3` Task "Next sprint task", Client SOW `Globex: Support`, sprint 5
- Sprint 4's end date (2026-12-21) passing does not end it: it stays active until someone completes it in Jira.
- The replay scenarios in `tests/replay/scenarios/` were recorded from the SCRUM issues. Leave their summaries, statuses, parents and descriptions as they are.

## Driving conventions

- Start from the baseline. A recipe that writes to Jira restores what it wrote before cleanup.
- Use `$V run` for every Non-interactive command and `$V tty` only for a journey that needs a terminal.
- Treat commands as literal: keep quoting and flags as written.
- `ergon <command> --help` is the source of truth for flags and `--json` fields; a recipe that disagrees with it is stale.

## Proof and skip reporting

- CLI proof is the `.cmd`, `.out`, `.err` and `.code` files `$V run` writes.
- A write is proved by a second read: ergon's own read command, and `$V jira GET` for what landed in Jira.
- Name the feature id and entry point with each artifact you cite.
- Report an unreachable entry point with the command tried and the precondition the site lacks. A skipped entry point is reported as skipped, never as verified through another one.

## Features

- [Read an issue](./read-issue.md): `ergon get`, human and `--json`, links and Children.
- [List and search](./list-and-search.md): `ergon ls` and `ergon search`, filters and `--json`.
- [Create an issue](./create-issue.md): `ergon new`, Non-interactive and at the prompts, description from flag, file or pipe.
- [Comment](./comment.md): `ergon comment` and `ergon comments`, add, edit, read back, refusals.
- [Track time](./track-time.md): `start`/`stop`/`status`, `log`, `worklogs`, `unlog`.

Not yet mapped: `edit`, `move`, `check`, `labels`, `client-sows`, `sprints`, `blocked-by`, `duplicates`, `attachments`, `open`, `menu`.
