# ergon verification map

The maintained source for verifying ergon's user-facing behaviour. Read this index, then use the matching feature file as the recipe. The harness is `ergon-verify` (see [`../SKILL.md`](../SKILL.md)); below, `$V` is `.claude/skills/verify-ergon/scripts/ergon-verify` and `$RUN` the run id `setup` printed.

## Baseline preconditions

- A run made by `$V setup`, with `$V doctor $RUN` exiting 0.
- The free site holds project `SCRUM` (team-managed, board 1, no sprints) with these fixture issues, all unassigned, all reported by the site's one account:
  - `SCRUM-1` Task "Task 1", To Do
  - `SCRUM-2` Story "Task 2", In Progress
  - `SCRUM-3` Task "Task 3", In Progress
  - `SCRUM-4` Subtask "Subtask 2.1", To Do, under SCRUM-2 (Jira returns no `parent` for it)
  - `SCRUM-5` Epic "Epic 1", To Do
  - `SCRUM-6` Task "Task 5", To Do, Parent SCRUM-5
- The replay scenarios in `tests/replay/scenarios/` were recorded from these issues. Leave their summaries, statuses, parents and descriptions as they are.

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
