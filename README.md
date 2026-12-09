# ergon

CLI for Jira workflows.

## Setup

- Install Deno.
- `deno task ergon --help`
- Upgrading from a version that ran timers through Clockwork: stop any running
  Clockwork timer first. ergon no longer talks to Clockwork, so it can neither
  see nor stop one, and the `clockwork:` block in the config is ignored.

## Usage

- `ergon --help`
- Every command with `--json` lists its fields at the end of its `--help`. A
  listed key is always present: `null` (or `[]` for a list) when Jira had
  nothing, and missing only where the list says it may be Absent. Issue records
  no longer carry `epicKey` or `epicSummary`; an Epic is the Parent, in
  `parentKey` and `parentSummary`.
- When prompted for Epic, choose `None` to skip.
- Client SOW prompt defaults to last selected value.
- Labels prompt uses Jira labels with search and checkboxes.
- Epic prompt supports search input.
- Use `--no-cache` to force fresh Jira metadata; the saved Cache is left as it
  was.

### Discovering field values

Before scripting `ergon new`, list what Jira will accept:

```
ergon labels [--filter <substring>] [--json]
ergon client-sows <PROJECT> [--json]
ergon sprints <PROJECT> [--json]
```

All three always query Jira rather than the metadata cache, so they report what
is valid now. `--json` gives labels as `["a", "b"]` and Client SOWs as
`[{"id": "...", "value": "..."}]`; `ergon new --client-sow` accepts either the
id or the value.

`ergon sprints` lists the project's open sprints — the active one first, then
the upcoming ones in board order — each once, with the boards that show it:

```
ID    STATE   NAME          START       END         BOARDS
1329  active  Oct 12 - 16   2026-10-12  2026-10-19  PCK Sprint Board (373), Unified Client Board (26)
1330  future  Oct 19 - 23   2026-10-19  2026-10-26  Unified Client Board (26)
```

`--json` gives
`[{"id", "name", "state", "startDate", "endDate", "boards":
[{"id", "name"}]}]`,
with dates as Jira's ISO instants or `null`. `--sprint` accepts any of these
ids; a name is matched among active sprints only, so an upcoming sprint is
written by its id.

### Scripted creation

Run without a terminal on both stdin and stdout — piped, captured with
`KEY=$(ergon new …)`, or started by a script or agent — `ergon new` is
Non-interactive on its own: it never prompts, and inherits Client SOW and labels
from the parent issue. At a terminal, `--non-interactive` does the same, for a
shell loop that should never stop at a prompt:

```
ergon new "Fix login" --non-interactive --parent PCK-12
```

- Where a Non-interactive run lacks a value it cannot do without, it fails at
  once naming the flag: `--project` when neither the flag nor config names one,
  `--summary` when no summary was given.

- The parent is `--parent`, or the epic when `--parent` is omitted.
- Anything passed explicitly wins; `--labels` replaces the inherited set rather
  than adding to it.
- Where the parent has nothing, project config defaults apply.
- The remembered Client SOW is ignored, so the same command always produces the
  same issue.
- Use `none` to clear a field: `--labels none`, `--client-sow none`,
  `--epic none`, `--sprint none`.
- `--sprint` takes a sprint id, `active`, or an active sprint's name, resolved
  as `ergon edit --sprint` resolves it: `--sprint "Sprint 5"` needs no terminal.

Interactive runs inherit the same way, from the parent or the epic — including
an epic picked at the prompt — and one with no labels falls through to the
configured ones. The difference is that the inherited Client SOW is only the
default the Client SOW prompt offers, and the label prompt appears when neither
`--labels`, the parent nor config supplied labels.

### A description from a file or a pipe

A description worth writing in markdown is one too long to quote into a shell,
so `--description` can also name where the text is:

```
ergon new "Fix login" --non-interactive --parent PCK-12 \
  --description-file spec.md
ergon new "Fix login" --non-interactive --parent PCK-12 \
  --description-file - <<'EOF'
## Acceptance criteria

- [ ] The redirect preserves the query string
EOF
ergon log PCK-12 2h --description - < note.md
```

- `--description-file <path>` reads the description from that file, and `-` as
  the path means stdin. `--description -` means stdin too, as it already does on
  `ergon edit` and `ergon comment`.
- `--description-file` exists on `ergon new` alone, because `ergon new` is the
  only command that prompts and so the only one where stdin is contended.
  Elsewhere `--description - < spec.md` already reads a file
  ([ADR 0012](./docs/adr/0012-a-file-flag-only-where-stdin-is-contended.md)).
- A piped stdin makes the run Non-interactive, so `--description - < spec.md`
  needs no other flag. Typing the description into stdin at a terminal is
  refused, because `ergon new` would consume stdin and then hang waiting for an
  answer to the epic prompt. Pass `--non-interactive`, or use
  `--description-file <path>`, which leaves stdin alone and still prompts.
- Passing both `--description` and `--description-file` is refused rather than
  resolved by precedence.
- An empty file, a whitespace-only file and an empty pipe are refused: naming a
  file asserts there is text in it, and a generator that produced nothing should
  not create an issue someone has to clean up. `--description ""` still means no
  description, as it always has.
- The file is read, and its markdown checked, before the first prompt and the
  first Jira call — so a mistyped path or an image ergon cannot write costs an
  error rather than six answered prompts. A refusal names the file and the line
  of each problem, as `ergon check` does: `spec.md:4:1: unexpressible: …`.
- `none` is not a sentinel here. `--description-file none` reads a file called
  `none`; omit the flag to create an issue with no description.

### Checking a draft

Every rich-text write (`ergon new --description`, `ergon edit --description`,
`ergon comment` and `ergon log --description`) checks its markdown before Jira
sees it. `ergon check` runs the same check and writes nothing:

```
ergon check draft.md
ergon check - < draft.md
ergon check draft.md --allow local-path
```

Each problem is a Finding, printed one per line in source order:

```
draft.md:3:1: wiki: Jira wiki heading "h3."; write "###"
draft.md:7:12: local-path: local path "/Users/me/notes.md"; a teammate can't open it. Link the file on GitHub, or quote what matters
```

- `ergon check` prints Findings on stdout and exits 1 when it found any, 0 when
  it found none, and 2 when it could not check: bad usage, an unreadable file,
  or a project list it could not fetch (see below). The error goes to stderr.
- A write refuses any Finding: it prints them on stderr in the same form,
  followed by a line naming `ergon check` and `--allow`, and writes nothing. A
  Finding names its draft by path, `-` for stdin, the flag for inline text, or
  `editor` for the editor buffer.
- `unexpressible` is markdown ergon cannot write at all: an image, raw HTML,
  code inside bold, a list only partly a checklist. Nothing waives it.
- The Suspect rules catch markdown ergon would write faithfully but that is a
  mistake in a Jira body nearly every time: `wiki` (an `h3.` heading,
  `{{monospace}}`, `{code}`, `{noformat}`, `{panel}`, `{quote}`, `{color}`),
  `table` (pipe rows with no `| --- |` delimiter row), and `local-path`
  (`/Users/`, `/home/`, `/tmp/`, `/private/`, `/var/folders/`, `~/`, `$TMPDIR`,
  `.scratch/`, `file://`). Wiki markup inside a code span or a fence is never
  flagged; a path is, wherever it is.
- `--allow <rule>` waives one Suspect rule and can be repeated:
  `--allow wiki --allow local-path`. `ergon check`, `new`, `edit`, `comment` and
  `log` all take it, so a clean check with the same flags means the write goes
  through. `--force` waives no Finding; it only overwrites content ergon cannot
  reproduce ([ADR 0016](./docs/adr/0016-a-write-refuses-suspect-markdown.md)).
- Replacing a description or a comment that already holds a Suspect match does
  not refuse that match again. Each one the current content has is noted on
  stderr, `note: 3:12: local-path: already in the current content`, and the
  write goes ahead. A second copy, or a new match, is still refused. The Suspect
  check waits for the current content to be fetched; markdown ergon cannot write
  is refused before any Jira call.

### Ticket keys, line breaks and tildes

- A bare ticket key such as `PCK-123` in a body becomes a link to that ticket
  when its project exists on the site, keeping bold or italics around it. A key
  in code or in a link, or one whose project the site lacks (`GPT-4`, `UTF-8`),
  is left as it is. Reading a body back shows such a link as the bare key again,
  so what you wrote is what you read.
- Which projects exist is cached in `~/.config/ergon/cache/project-keys.json`. A
  key whose project the cache lacks refetches the project list, once per run; a
  body with no key reads nothing. A failed fetch fails the write, and makes
  `ergon check` exit 2, rather than guessing. Reading never fetches: a link to a
  project not yet cached reads back as an explicit link, which writes back as
  one.
- A line break inside a paragraph is a space, as any markdown renderer shows it,
  so a hand-wrapped paragraph posts as one paragraph. End a line with `\` for a
  hard line break.
- A `~` reads back bare unless it could strike text through (`~a~`) or open a
  fenced block (`~~~` at the start of a line), where it reads back as `\~`.

### Reading an issue

`ergon get <KEY> --json` returns an issue as a machine-readable object, and is
the intended way for an agent to find out what an issue asks for:

```json
{
  "key": "PCK-12",
  "summary": "Fix login redirect",
  "description": "- reproduce on staging\n- check the 302 target",
  "descriptionDegraded": [],
  "status": "In Progress",
  "statusCategory": "indeterminate",
  "reporter": "Ada Lovelace",
  "labels": ["backend"],
  "created": "2026-08-01T09:12:00.000+0100",
  "updated": "2026-08-14T11:04:31.000+0100",
  "statusSince": "2026-08-09T15:40:12.000Z",
  "priority": "Medium",
  "dueDate": "2026-08-20",
  "sprints": [{ "name": "Aug 17 - 21", "state": "active" }],
  "clientSow": "Peacock: Marketing",
  "links": [
    {
      "id": "33550",
      "phrase": "is blocked by",
      "key": "PCK-9",
      "summary": "Pin the runner image",
      "status": "Done"
    }
  ],
  "children": [
    {
      "key": "PCK-14",
      "summary": "Handle the 302 target",
      "issueType": "Task",
      "status": "Ready for QA",
      "statusCategory": "indeterminate",
      "assignee": null
    }
  ]
}
```

- `description` is the issue body as markdown, or `null` when there is none.
  Headings, lists, checklists, quotes, rules, code blocks, tables, links and the
  bold/italic/code/strikethrough marks all survive, and can be written straight
  back with `ergon edit --description`. Inline code inside bold, italics or
  strikethrough (``**run `x` now**``) is refused on every write before anything
  reaches Jira, because Jira's code formatting combines only with a link; inline
  code inside a link is written.
- `descriptionDegraded` names constructs whose shape markdown could not carry —
  `["panel"]` means the text is all there and the panel is not. It is `[]` when
  the body rendered cleanly, which is also when the body can be written back.
  Text is never dropped without being reported here
  ([ADR 0010](./docs/adr/0010-markdown-is-ergons-rich-text-format.md)).
- `statusCategory` is the stable key (`new`, `indeterminate`, `done`), so it can
  be tested against without knowing a project's status names.
- `reporter` is the display name of the person Jira records as asking for the
  issue — whoever filed it, unless they named someone else. An issue filed
  through ergon names the account ergon runs as, whoever the request came from.
  It is `null` when Jira reports no Reporter, and missing when Jira hides the
  name, as a comment's `author` is. Missing from `ls` and `search` too.
- `created` and `updated` are Jira's own timestamps, passed through unparsed.
- `statusSince` is when the issue entered the status it shows, as a UTC ISO
  instant: its last Transition — any change of status name, one within a
  category included — or `created` if it has never had one. Unlike `updated`, a
  comment or an edit does not reset it. It is missing from `ls`, and from `get`
  when the changelog could not be read (a warning on stderr says so).
- `priority` is the Jira Priority name, or `null`. It is reported but never
  ordered by: the ordering the board carries is `--order board`.
- `dueDate` is Jira's due date as `YYYY-MM-DD`, or `null`.
- `sprints` is the issue's whole sprint history in the board's own order, not
  chronology — a ticket carried over twice reports three, and one planned ahead
  reports a sprint it is not yet working in. `[]` means no sprint.
- `clientSow` is the Client SOW's display value, or `null`.
- `links` holds every link Jira reports, each `phrase` reading from the issue
  you asked about — `"is blocked by"` on one issue is `"blocks"` on the other.
  Links only come back from `ergon get`; `ls` and `search` leave them out.
- `children` lists every issue whose Parent is this one, by key: direct Children
  only, Done ones included, never capped — so counting `statusCategory: "done"`
  says how far along the issue is. `[]` means it has none. Jira's Parent-Child
  link type is not a Child; it shows under `links`. Like `links`, `children` is
  missing from `ls` and `search`, and from `get` when the Children could not be
  searched (a warning on stderr says so).
- A field ergon did not fetch is **missing** rather than `null`: `links` has no
  key at all on an issue that came from `ls`, and `sprints`/`clientSow` have
  none for a project config has never heard of. `null` always means ergon looked
  and Jira had nothing
  ([ADR 0006](./docs/adr/0006-absent-means-not-fetched.md)).

The human-readable `ergon get` output lists the fields, links and Children, then
prints the body below a blank line — the same markdown as `description`,
unindented so it copies out intact. An issue with no body ends at its fields,
and a `degraded:` line names what `descriptionDegraded` would. `reporter:` reads
`(nobody)` when Jira reports none and `(hidden)` when it hides the name:

```
PCK-12 [In Progress] Fix login redirect
  type:     Task
  project:  PCK
  reporter: Ada Lovelace
  assignee: Lukasz Czyzykowski
  since:    2026-08-09
  links:
    is blocked by PCK-9 [Done] Pin the runner image
    relates to PCK-31 [To Do] Audit CI secrets

- reproduce on staging
- check the 302 target
```

### Listing issues

```
ergon ls --json                            # the same issue shape, as an array
ergon ls --order board --sprint            # the active sprint, as the board shows it
ergon ls --sprint --json
ergon ls --since 2026-09-17 --json         # only what has moved since
```

- `--json` emits an array of the object `ergon get --json` returns, so one
  parser handles both, and one request replaces one `get` per key. An empty
  result is `[]`; without `--json` it stays `No issues found.`
- `--order` takes `board` or `updated`, and defaults to `updated`. `board` is
  the order the board shows: the active sprint, then each upcoming sprint in the
  board's sequence, then the backlog, in drag order within each. It lists what
  is on the board — its own filter, so another project's issue on the same board
  takes its place — narrowed by the other flags. Done issues stay in open
  sprints and are dropped from the backlog, as on the board. The board is the
  project's `sprintBoardId`; without `--project` every configured project must
  name the same one, since an order across boards is one nobody chose
  ([ADR 0013](./docs/adr/0013-board-order-belongs-to-the-board.md)). `--limit`
  cuts the ordered list. `--order rank` is gone and errors naming `board`.
- `--sprint` keeps every status in the open sprint and does not change the
  ordering. Finished work is told apart by status category, never resolution,
  which this Jira's workflows do not set.
- `--since` takes a date, not an instant, and bounds the list to issues updated
  on or after it.
- Naming a project asserts ergon is configured for it, so `--project` on an
  undeclared project is an error. A cross-project sweep that happens to return
  an issue from an unknown project still returns it, with `sprints` and
  `clientSow` missing.

### Searching issues

```
ergon search "login redirect"                  # any project, most recently updated first
ergon search "login redirect" --project PCK --json
ergon search sso --status "In Progress,Blocked"
```

- Matches the text anywhere in an issue (JQL `text ~`), in everyone's issues,
  not only yours.
- `--json` emits the same array `ergon ls --json` does. An empty result is `[]`;
  without `--json` it stays `No issues found.`
- `--project` on an undeclared project is an error, as on `ls`: Jira answers an
  unknown key with no issues rather than an error, so a typo would read as
  nothing found. `--status` is not checked, so a misspelt status finds nothing.

### Tracking time

```
ergon start PCK-12                 # open an Interval on PCK-12
ergon stop PCK-12                  # log it to Jira as a Worklog
ergon stop PCK-12 --at 17:30       # it stopped at 17:30 on the day it started
ergon stop --all                   # stop every open Interval
ergon status [--json]
```

```
Started PCK-12: Fix login redirect
Logged 1h 20m on PCK-12 (45188)
```

- An open Interval is a file in this machine's Ledger, `~/.config/ergon/timers/`
  ([ADR 0015](./docs/adr/0015-a-running-interval-is-local.md)). Several can be
  open at once, one per issue, so parallel sessions on different issues each
  keep their own time. Their Worklogs overlap in Jira; ergon does not apportion
  them.
- `start` checks the key with Jira first, so a typo fails at once and opens
  nothing. Starting an issue already open prints
  `PCK-12 already running since 09:14` and succeeds, so two sessions on one
  issue never bill it twice. It then lists any other open Intervals. Without a
  key, an Interactive `start` takes the last issue used; a Non-interactive one
  fails.
- `stop KEY` posts that issue's Interval as a Worklog starting when it started,
  prints the Worklog's id, and deletes the file. A key with nothing open prints
  `PCK-12 not running` and succeeds, so `ergon stop X && ergon start Y` chains
  hold.
- A keyless `stop` succeeds with `not running` when nothing is open. Without a
  terminal it refuses once anything is open, listing the open Intervals, so a
  script never stops another session's work. At a terminal it stops the only
  open Interval, or asks which one.
- `--at HH:MM` ends the Interval at that local time on the day it started. It
  must be after the start and not in the future. `--all` takes no key and no
  `--at`, and exits non-zero when any Interval stayed open.
- An Interval opened before today is never posted without `--at`:
  `PCK-12 has been running since Mon 16:38; pass --at HH:MM to say when it stopped`.
  Every command warns of one on stderr, leaving stdout and `--json` untouched.
- An Interval under a minute is discarded:
  `PCK-12 ran under a minute; not logged`.
- A failed post leaves the Interval open and exits non-zero, so no time is lost
  to a network error. Before posting, `stop` looks for its own Worklog with the
  same start on the issue, so a `stop` retried after a post that landed only
  deletes the file: `PCK-12 was already logged (45188)`.
- `status` lists one line per open Interval,
  `PCK-12 Fix login redirect — 1h 12m`, marked `(since Mon 16:38)` when opened
  before today, or `Timer: none`, then today's logged total. `--json` gives
  `{"intervals": [{"issueKey", "summary", "startedAt", "elapsedSeconds"}], "todaySeconds", "todayFormatted"}`,
  with `intervals` ordered by start and `[]` when nothing is open.

### Reading a day's time

```
ergon worklogs                     # today, by issue
ergon worklogs --date 2026-09-17
ergon worklogs --json
```

```
PCK-12  45188  09:14  1h      Paired on the redirect bug
PCK-12  45231  11:02  45m     Reviewed the fix
PGR-4   45302  14:30  2h 15m  Sprint planning

Total: 4h
```

- One line per worklog, not per issue: two blocks on the same ticket at
  different times of day are two facts.
- The second column is the worklog's Jira id, which is what `ergon unlog` takes.
  Key then id is the order it is typed in.
- `--json` gives
  `[{"id", "issueKey", "started", "timeSpentSeconds", "description",
  "descriptionDegraded"}]`,
  ordered earliest first. `started` is Jira's own timestamp, passed through
  unparsed, and `description` is `null` when the worklog carries no comment.
- `descriptionDegraded` names what a worklog comment lost on the way out — a
  panel that reads as a quote, an attachment that reads as its filename — and is
  empty when it lost nothing. The human listing appends the same thing as
  `(degraded: panel)`, because degrading is never silent.
- Only your own worklogs on the day asked for are listed.
- ergon reads time back from Jira. Jira sees every worklog — a stopped Interval,
  `ergon log`, and anything typed into the Jira UI — so it is the only place a
  day is whole
  ([ADR 0008](./docs/adr/0008-jira-is-the-record-of-logged-time.md)).
- `ergon status` gets today's total from the same reading, so the two cannot
  disagree. It keeps its own subject — the open Intervals — and takes no
  `--date`, because an open Interval only means anything now.

### Removing a worklog

```
ergon unlog PCK-12 45188
```

```
Removed 1h on PCK-12 at 2026-09-17 09:14 (45188): Paired on the redirect bug
```

- Both the issue key and the worklog id are required, and the id is the one
  `ergon worklogs` prints. Unlike `ergon edit` or `ergon comment`, the key does
  not fall back to the last issue worked on: here it is half of Jira's address
  for the worklog rather than the subject of the command, and a stale fallback
  would report "no such worklog" for an id that exists.
- There is no confirmation prompt. The id is the deliberate act — it is read off
  a listing, not typed from memory — and an id naming no worklog on that issue
  is refused before anything is removed. That refusal is the whole of the
  protection, not a nicer error: Jira does not check the issue key in a worklog
  delete, so addressing one issue's worklog id to another issue removes it
  anyway. ergon resolves the id against the issue's own worklogs first, and
  never sends a `DELETE` it has not already found.
- The receipt is the only record of what went: Jira cannot restore a worklog, so
  the line is what a re-log is typed from. It carries the date as well as the
  time, because `ergon log` defaults `--date` to today.
- Only your own worklogs can be removed. A colleague's is refused by naming
  them, with no flag to override, so `ergon unlog` cannot reach a worklog that
  `ergon worklogs` is unable to show you.
- A worklog cannot be edited, only removed and logged again
  ([ADR 0011](./docs/adr/0011-a-worklog-is-removed-and-re-logged.md)).
- Removing sends `adjustEstimate=leave`, so it does not touch the issue's
  remaining estimate. Jira's default would add the removed time back, which
  sounds like the inverse of logging but is not: logging only subtracts down to
  zero, so on an issue carrying no estimate a remove-then-re-log invents a
  remaining estimate out of the hours it just removed.
- Neither `ergon log` nor `ergon unlog` notifies the issue's watchers.

### Linking issues

```
ergon blocked-by PCK-9           # the last issue is blocked by PCK-9
ergon blocked-by PCK-12 PCK-9    # PCK-12 is blocked by PCK-9
ergon blocked-by PCK-9 PCK-12    # the reverse, by flipping the keys
ergon duplicates PCK-12 PCK-4    # PCK-12 duplicates PCK-4
ergon blocked-by PCK-12 PCK-9 --remove
```

- With one key the issue is the last one worked on, like `ergon move`. With two,
  the first is the issue and the second is the other end.
- The relation always reads left to right, so there is no `blocks` command —
  flip the two keys instead.
- Running the same command twice is harmless: it reports the link was already
  there rather than failing. `--remove` on a link that was never there says so
  and also succeeds.
- Only these two link types can be written. `ergon get` still shows every kind
  Jira reports, including `relates to` and plugin-owned types, so an issue may
  display links no ergon command could have created — remove those in Jira
  ([ADR 0005](./docs/adr/0005-one-command-per-writable-link-type.md)).
- Jira's Parent-Child link type is not ergon's Parent and is deliberately not
  writable here. Set a Parent with `ergon new --parent`.

### Commenting on an issue

`ergon comment` appends a comment to an issue. With no `--body` it opens an
empty buffer in `$VISUAL` or `$EDITOR`; quitting without typing posts nothing.
Without a terminal it opens no editor and fails naming `--body`.

```
ergon comment PCK-12 --body "Deployed to staging; waiting on QA."
ergon comment PCK-12 --body - <<'EOF'
Reproduced on staging.
The 302 target is wrong.
EOF
ergon comment PCK-12
```

- The issue key is optional and falls back to the last one, like `ergon edit`.
- The body is a flag rather than a positional argument, because the key is
  optional: `ergon comment "some text"` would otherwise be ambiguous.
- `--body ""` is an error, not a clear. A description can be blank; a comment
  cannot. `--body -` with nothing on stdin is refused too, before Jira is
  called.
- The receipt names the id of the comment it created, which is the handle every
  later operation needs. `--json` returns the comment itself, in the same shape
  `ergon comments --json` lists.
- Comment bodies are markdown, on the same terms as descriptions
  ([ADR 0010](./docs/adr/0010-markdown-is-ergons-rich-text-format.md)).

Editing one corrects a past utterance, which is a different act from rewriting
what the issue currently asks for — that is `ergon edit`.

```
ergon comment PCK-12 --id 10234            # opens that comment, prefilled
ergon comment PCK-12 --id 10234 --body "…" # replaces it outright
```

- A comment is addressed by its Jira id and nothing else. There are no ordinals
  and no `last`: adding one hands back its id, so the caller already holds it.
  An id belonging to another issue is left to Jira, which 404s.
- ergon refuses to rewrite a comment holding lists, code, tables, or formatting,
  because it cannot reproduce them. `--force` with `--id` and `--body` replaces
  such a comment outright; it is not available on the editor path, where you
  would be amending a copy without seeing what was already lost.
- A restriction on a comment survives the edit, and the receipt names it.
  Restrictions are never authored — there is no `--visibility` flag.
- Editing someone else's comment needs a Jira permission most people do not
  hold; Jira's own 403 is what you get back.

### Reading comments

`ergon comments` prints an issue's comments as a thread, oldest first.

```
ergon comments PCK-12
ergon comments PCK-12 --json
```

```
10234  Lukasz Czyzykowski  2026-08-14 11:04
  Deployed to staging.
  Waiting on QA.

10235  Ada Lovelace  2026-08-15 09:20  (edited 2026-08-15 09:22)  (degraded: table)
  Results below
  Case | Result
```

- The issue key is optional and falls back to the last one, like `ergon edit`.
- Bodies print whole. There is no command that shows a single comment, so a
  truncated listing would leave nothing able to read one.
- `(edited ...)` appears only when a comment has been revised since it was
  written, and `(degraded: ...)` names anything whose formatting could not be
  reproduced in the terminal — read those in Jira
  ([ADR 0010](./docs/adr/0010-markdown-is-ergons-rich-text-format.md)).
- Every page is fetched, so the thread is never a partial history.
- `--json` returns the comments as an array, each carrying `id`, `author`,
  `body`, `bodyDegraded`, and Jira's own `created`/`updated` timestamps.
  `visibility` is `null` on an unrestricted comment, and `author` is Absent when
  Jira hides it.

### Listing and downloading attachments

`ergon attachments` lists the files attached to an issue, one per line, oldest
first, and with `--download <dir>` fetches them.

```
ergon attachments PCK-12
ergon attachments PCK-12 --json
ergon attachments PCK-12 10423 10424
ergon attachments PCK-12 --download ./att
ergon attachments PCK-12 10423 --download ./att --json
```

```
10423  47 KB  2026-10-02 14:11  Jane Doe  checkout-error.png
10424  512 B  2026-10-02 14:30  Jane Doe  server log 2026-10-02.txt
```

- The issue key is optional and falls back to the last one, like
  `ergon comments`, but only when no arguments are given: the first argument is
  always the key, so naming ids means naming the issue too.
- Attachment ids after the key narrow the listing, and `--json`, to those
  Attachments, still in Jira's order. An id that is not on the issue refuses the
  run and prints nothing else; the refusal names every unknown id.
- Columns are id, size, timestamp, author and filename. The filename is last
  because it is the only field that can contain spaces. A hidden author leaves
  its column empty.
- Sizes are rounded, base 1024; the exact byte count is in `--json`. Timestamps
  are Jira's own, as in `ergon comments`.
- A screenshot pasted into a Description reads in `ergon get` as its filename;
  match that filename against this listing to find the Attachment. ergon does
  not make the match itself, because a filename need not be unique on an issue.
- `--json` returns a bare array, each carrying `id`, `filename`, `mimeType`,
  `size` (bytes), Jira's own `created`, and `author`, which is absent when Jira
  hides it. No content URL is included: fetching one needs ergon's credentials.
- `--download <dir>` fetches every selected Attachment — all of them, or only
  the named ids — into `<dir>`, creating it if missing. Each lands at
  `<dir>/<id>-<name>`, where `<name>` is the filename with any directory parts
  dropped (`attachment` if nothing usable is left), so two files sharing a name
  never collide and none can be written outside `<dir>`. Control characters are
  stripped, and a name too long for the filesystem is cut, keeping its
  extension, so that `<id>-<name>` stays within 200 bytes. Downloaded lines end
  with `→ <absolute path>`, and in `--json` each downloaded object gains an
  absolute `path`; `filename` stays Jira's own.
- Downloads run one at a time, with no progress output, and print once every
  file has landed. Each goes through a temp file renamed into place, so an
  interrupted run never leaves a truncated file under the final name. An
  existing file is overwritten — an Attachment never changes — so re-running is
  safe. There is no size cap: check sizes in the listing and name ids to skip
  the large ones.

### Editing an issue

Name a field and `ergon edit` writes that field; name none and it opens the
current description in `$VISUAL` or `$EDITOR`, where saving an unchanged buffer
writes nothing. Without a terminal it opens no editor and fails naming the field
flags.

```
ergon edit PCK-12
ergon edit PCK-12 --summary "Fix login redirect"
ergon edit PCK-12 --due 2026-09-20
ergon edit PCK-12 --due none
ergon edit PCK-12 --sprint active
ergon edit PCK-12 --sprint none
ergon edit PCK-12 --assignee me
ergon edit PCK-12 --description - <<'EOF'
Steps to reproduce:
1. Log in
EOF
```

- The issue key is optional and falls back to the last one, like `ergon move`.
- A field write never opens an editor, so it is safe to run unattended, and the
  receipt names what was sent: `Updated PCK-12 (due, sprint)`.
- `--due` takes `YYYY-MM-DD`, or `none` to clear the date.
- `--sprint` takes a sprint id, a sprint name, `active` for the sprint Jira
  marks active, or `none` to take the issue out of its sprint. `active` asks
  Jira at the moment of the write, across every scrum board of the project:
  boards sharing a sprint give one answer, and different active sprints on
  different boards are refused, listed, rather than chosen between. It is Jira's
  flag, not the calendar, so it stays on last week's sprint until someone
  completes it. `current` is refused, naming `active`. The same holds for
  `ergon new --sprint`.
- `--assignee` takes `me`, the account ergon's credentials belong to, or `none`
  to unassign the issue. It replaces whoever held the issue without asking; Jira
  keeps the change in the issue's history. Other people cannot be named yet.
  `ergon new --assignee` takes the same values; without it a new issue gets the
  project's default Assignee, which on PCK and PGR is nobody.
- `--description ""` clears the description. `none` is not a sentinel here: it
  would collide with a real description. An empty pipe does not clear it:
  `--description -` with nothing on stdin is refused, as on `ergon new`.
- Descriptions are markdown. Markdown ergon cannot express — an image, raw HTML,
  or a nesting Jira's schema forbids such as a table inside a list item — is
  refused by name, with no flag to override it: the draft is yours, so rewrite
  it. There is no way to write literal unformatted text; fence it instead.
  Suspect markdown is refused too, unless waived with `--allow` (see
  [Checking a draft](#checking-a-draft)).
- Rewriting a description ergon could not reproduce is refused separately, since
  that content is someone else's and Jira keeps no undo. Pass `--force` with
  `--description` to replace it outright, or edit it in Jira; `--force` is not
  available on the editor path
  ([ADR 0010](./docs/adr/0010-markdown-is-ergons-rich-text-format.md)). That
  refusal applies only when the description is in play — setting a due date on
  an issue whose description holds a panel is not refused.
- Other fields stay where they were: status is `ergon move`, and labels, Client
  SOW and Epic are set at creation by `ergon new`.

## Configuration

Config file location: `~/.config/ergon/config.yaml`.

Project defaults example (used by `ergon new`). Override `sprintFieldId` if
needed:

```yaml
defaults:
  projects:
    PCK:
      fields:
        clientSowFieldId: customfield_10200
        clientSowValue: "Client SOW A"
        labels:
          - client-a
        sprintBoardId: 123
        sprintFieldId: customfield_10020
```

`clientSowFieldId` is required for any project that sets a Client SOW — there is
no default, so `ergon new` fails naming the key rather than writing to a guessed
field ([ADR 0002](./docs/adr/0002-no-default-client-sow-field-id.md)). A project
that never sets one needs no Client SOW configuration at all.

`sprintBoardId` is the board the project lives on. It is the board
`ergon ls --order board` reads, and it settles `--sprint active` when the
project's boards disagree about which sprint is active; projects sharing one
board should name the same id.

## Checks

Run a quick API check:

- `nix develop -c deno run --allow-net --allow-read --allow-env scripts/check-api.ts <ISSUE_KEY>`

TypeScript carries no comments
([ADR 0017](docs/adr/0017-code-carries-no-comments.md)), checked on changed
lines only:

- `deno task check:comments` checks the staged diff, as the pre-commit hook
  does.
- `deno task check:comments <base>` checks the commits since `<base>`, as CI
  does.

## Tests

- `deno task test` (uses read/write/env permissions)

## Coverage

- `deno task coverage` (uses read/write/env permissions)
- `deno task coverage:report`

## Mutation testing

[StrykerJS](https://stryker-mutator.io) changes the code one small edit at a
time and runs the tests against each change. A mutant the tests still pass is a
_survivor_: a change no test notices. Only the domain modules are mutated (see
`mutate` in `stryker.config.json`).

- `deno task mutate [file[:from-to]…]` mutates the whole scope, about twelve
  minutes, or only the files or line ranges given. Reports land in
  `reports/mutation/` (`mutation.html` to browse, `mutation.json` to read).
- `deno task mutate:diff` mutates only the lines this branch changed since
  `origin/develop` and fails on any survivor or timeout. The pre-push hook runs
  it, once a clone has run `git config core.hooksPath .githooks`; it gives up
  after three minutes.

A mutant no test can kill changes nothing observable, so the code it mutates is
redundant: the fix is to simplify that code away, not to disable the mutant.
There are no `// Stryker disable` comments; TypeScript carries none
([ADR 0017](docs/adr/0017-code-carries-no-comments.md)).

Stryker comes from npm into `node_modules/`; after changing its version in
`deno.json`, run `deno install` so the next run does not stop to download it.
See [ADR 0020](docs/adr/0020-mutation-testing-runs-before-push-not-in-ci.md) for
why this runs before push and not in CI.
