# List and search

`ergon ls` lists issues, by default yours, most recently updated first; `ergon search <text>` finds issues by text across everyone's work. Both emit the `get --json` record shape as an array with `--json`.

## Sub-features

- `ls-mine` lists issues assigned to the operator.
- `ls-all` lists everyone's issues with `--all`.
- `ls-filters` narrows by `--project`, `--in-progress`, `--blocked`, `--since`, `--limit`.
- `ls-board` orders by the board with `--order board`.
- `search-text` matches text anywhere in an issue, with `--project` and `--status`.
- `empty` prints `No issues found.`, or `[]` with `--json`.

## How to get to it (user POV)

- `ergon ls [flags]` in a terminal.
- `ergon search "<text>" [flags]` in a terminal.
- Either with `--json` from a script.

## Driving it with ergon-verify

Preconditions:

- Baseline fixtures unchanged; nothing on SCRUM is assigned to the site account.

- **Mine, empty.** Run `$V run $RUN -- ls`. Exit 0, stdout `No issues found.`; with `--json`, `[]`.
- **Everyone's.** Run `$V run $RUN -- ls --all --project SCRUM`. Exit 0; six lines, SCRUM-1 to SCRUM-6, each `KEY [Status] Summary`.
- **Filter.** Run `$V run $RUN -- ls --all --project SCRUM --in-progress --json`. An array holding exactly SCRUM-2 and SCRUM-3.
- **Search.** Run `$V run $RUN -- search "Task" --project SCRUM`. Exit 0; SCRUM-1, -2, -3 and -6.
- **Search by status.** Run `$V run $RUN -- search "Task" --project SCRUM --status "In Progress" --json`. SCRUM-2 and SCRUM-3 only.
- **Undeclared project.** Run `$V run $RUN -- ls --project NOPE`. Non-zero exit; stderr says there is no configuration for NOPE.

## Gotchas

- `ls` without `--all` is the operator's issues only, and the fixtures are unassigned: an empty list there is correct, not a failed fetch.
- `ls --order board` and `ls --sprint` need sprints, so drive them on ERG: `$V run $RUN -- ls --order board --project ERG --all` lists ERG-2, ERG-3, ERG-1 (active sprint, next sprint, backlog), and `ls --sprint --project ERG --all` lists ERG-2 alone. SCRUM's board 1 is a simple board without sprints.
- `--status` is not checked: a misspelt status finds nothing and exits 0.
- Search is eventually consistent: an issue created seconds ago may not be found yet.
