# Comment

`ergon comment <KEY>` adds a comment written in markdown, or with `--id` edits one; `ergon comments <KEY>` reads an issue's comments back as markdown. Every write checks its markdown first and refuses a Finding.

## Sub-features

- `comment-add` adds a comment from `--body` or stdin and prints its id.
- `comment-read` lists comments, human and `--json`, bodies as markdown.
- `comment-edit` replaces a comment's body with `--id`.
- `comment-refuse` refuses Suspect markdown (`wiki`, `table`, `local-path`) unless `--allow`ed, writing nothing.
- `comment-autolink` turns a bare key of an existing project into a link, read back bare.

## How to get to it (user POV)

- `ergon comment SCRUM-1 --body "<markdown>"`.
- `ergon comment SCRUM-1 --body - < note.md`.
- `ergon comment SCRUM-1 --id <id> --body "<markdown>"` to edit.
- `ergon comments SCRUM-1 [--json]` to read.

## Driving it with ergon-verify

Preconditions:

- Baseline fixtures. Note each comment id you create, to delete in cleanup.

- **Add.** Write `note.md` holding `**verify-ergon** see SCRUM-2` plus a two-item list, then run `$V run $RUN --stdin note.md -- comment SCRUM-1 --body - --json`. Exit 0; stdout is one record with the comment `id`, `bodyDegraded: []`, and the text and list of the file (the key shows as `[SCRUM-2](…/browse/SCRUM-2)` here; see Gotchas).
- **Read back.** Run `$V run $RUN -- comments SCRUM-1 --json`. The array holds a record with that `id`, `bodyDegraded: []`, and `body` equal to the file's markdown, `SCRUM-2` bare.
- **Second view.** Run `$V jira $RUN GET /rest/api/3/issue/SCRUM-1/comment/<id>`. `HTTP 200`; the ADF body has a `strong` mark and an inline link to `/browse/SCRUM-2`.
- **Edit.** Run `$V run $RUN -- comment SCRUM-1 --id <id> --body "edited by verify-ergon"`. Exit 0; `comments SCRUM-1 --json` shows the new body and a later `updated`.
- **Refuse.** Run `$V run $RUN -- comment SCRUM-1 --body "see /Users/me/notes.md"`. Exit non-zero; stderr has `local-path:` and a line naming `ergon check` and `--allow`; `comments SCRUM-1 --json` has no new record.
- **Restore.** `$V jira $RUN DELETE /rest/api/3/issue/SCRUM-1/comment/<id>`; `HTTP 204`.

## Gotchas

- Observed 2026-12-09 at 76419a8: `comment --json` echoes the new comment with the autolinked key as an explicit link (`[SCRUM-2](https://ergontest.atlassian.net/browse/SCRUM-2)`), while `comments --json` reads the same comment back with the key bare, as the README promises. Treat the `comments` read as the proof of the stored body; the echo's difference is a known open question, not a new failure.

- A bare key autolinks only once the run's project-key cache knows the project; the first write in a fresh run fetches the project list, so the cache file appears under the run's `home/.config/ergon/cache/`.
- `--body ""` is refused by the argument parser before ergon runs; that is a known gap (NOTES.md), not the empty-comment behaviour.
- Without `--body`, `comment` opens `$EDITOR`; the harness unsets it, so that path errors instead of hanging. Drive it with `$V tty` and `EDITOR` set only when verifying the editor path.
