# Read an issue

`ergon get <KEY>` shows one issue: its fields, links and Children, then its Description as markdown. `--json` gives the same as one object, the way an agent reads what an issue asks for.

## Sub-features

- `get-human` prints the field block and the body below a blank line.
- `get-json` emits one record with every listed `--json` field present.
- `get-parent` shows the Parent (an Epic or not) as `parent:` / `parentKey`.
- `get-children` lists direct Children, Done included.
- `get-unknown` fails clearly on a key that does not exist.

## How to get to it (user POV)

- `ergon get SCRUM-6` in a terminal.
- `ergon get SCRUM-6 --json` from a script or agent.

## Driving it with ergon-verify

Preconditions:

- Baseline fixtures unchanged.

- **Human view.** Run `$V run $RUN -- get SCRUM-6`. Exit 0; stdout starts `SCRUM-6 [To Do] Task 5` and has `parent:   SCRUM-5 Epic 1`.
- **JSON view.** Run `$V run $RUN -- get SCRUM-6 --json`. Exit 0; stdout parses as one object with `"key": "SCRUM-6"`, `"parentKey": "SCRUM-5"`, `"statusCategory": "new"`, and every key `ergon get --help` lists.
- **Children.** Run `$V run $RUN -- get SCRUM-5 --json`. `children` holds `SCRUM-6`.
- **Unknown key.** Run `$V run $RUN -- get SCRUM-999`. Non-zero exit, an error on stderr, empty stdout.
- **Second view.** Run `$V jira $RUN GET '/rest/api/3/issue/SCRUM-6?fields=summary,status,parent'` and compare summary, status and parent with ergon's output.

## Gotchas

- SCRUM-4 is a Subtask of SCRUM-2, yet Jira returns no `parent` for it; `parentKey: null` there is Jira's answer, not an ergon bug.
- `reporter` is the site account's display name. Do not paste it into anything committed: the replay recorder refuses scenarios holding it.
- `statusSince` and `children` may be missing (with a warning on stderr) if the changelog or Children search failed; rerun before calling it a bug.
