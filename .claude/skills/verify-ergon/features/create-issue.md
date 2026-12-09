# Create an issue

`ergon new` creates a Jira issue. Without a terminal it never prompts and inherits Client SOW and labels from the parent; at a terminal it prompts for Epic, labels and the rest.

## Sub-features

- `new-noninteractive` creates from flags alone and prints `Created KEY: Summary`.
- `new-parent` sets the Parent with `--parent`.
- `new-description` takes the body from `--description`, `--description-file <path>`, or stdin (`-`).
- `new-refusals` fails before any Jira write on a missing summary, an empty file, or a Finding in the markdown.
- `new-interactive` walks the prompts at a terminal.

## How to get to it (user POV)

- `ergon new "<summary>" --parent SCRUM-5` from a script (no terminal).
- `ergon new "<summary>" --description-file spec.md`, or `--description - < spec.md`.
- `ergon new "<summary>"` at a terminal, answering the prompts.

## Driving it with ergon-verify

Preconditions:

- Baseline fixtures; note every key you create, to delete in cleanup.

- **Create under a Parent.** Run `$V run $RUN -- new "verify-ergon $RUN" --parent SCRUM-5 --labels none`. Exit 0; stdout `Created SCRUM-N: verify-ergon <run>`.
- **Read it back.** Run `$V run $RUN -- get SCRUM-N --json`. `parentKey` is `SCRUM-5`, `labels` is `[]`.
- **Description from a pipe.** Write `body.md` with a heading and a checklist, then run `$V run $RUN --stdin body.md -- new "verify-ergon desc $RUN" --parent SCRUM-5 --description -`. `get SCRUM-M --json` returns the same markdown in `description` and `descriptionDegraded: []`.
- **Refusal.** Write `bad.md` containing `h3. Heading`, run `$V run $RUN -- new "never created" --description-file bad.md`. Non-zero exit, stderr `bad.md:1:1: wiki: …`; `$V run $RUN -- search "never created" --project SCRUM` finds nothing.
- **Interactive.** Run `$V tty $RUN -- new "verify-ergon tty $RUN"`, `$V wait $RUN 'Epic'`, `$V screen $RUN epic-prompt`, then answer each prompt with `$V keys`, capturing a screen per prompt, until `$V wait $RUN 'Created SCRUM-'`.
- **Second view.** `$V jira $RUN GET /rest/api/3/issue/SCRUM-N` shows the summary, parent and description.
- **Restore.** `$V jira $RUN DELETE /rest/api/3/issue/SCRUM-N` for each key created; `HTTP 204`.

## Gotchas

- The site has no Client SOW field and no sprints, so `--client-sow` and `--sprint` journeys fail here for want of the field, not ergon; report them as unreachable.
- At the Epic prompt `C-c` exits ergon with code 0 and creates nothing: check with `search` before deciding a run created an issue.
- A pipe on stdin makes the run Non-interactive; `$V tty` with no stdin redirect is the only way to see prompts.
