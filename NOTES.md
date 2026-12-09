# Notes

What the code, config and docs cannot tell you: how Jira really behaves, why a
choice was made, and the traps in the tooling. A decision with alternatives goes
in an ADR under `docs/adr/`; a term goes in `GLOSSARY.md`; what changed is in
git history.

## Progress

- [ ] The 339 survivors of the first full mutation run, `adf.ts` first (257): a
      test for each, or the redundant code it points at removed
- [ ] Run only the tests that import a mutated module, if the hook's three
      minutes prove tight
- [ ] `--sprint <name>` matching future Sprints, on `edit` and on `new` in both
      modes, through `listOpenSprints`. Today it matches only the Active Sprint,
      and `new` refuses names when Non-interactive, so an upcoming Sprint is
      writable only by id.
- [ ] A command that takes up an issue in one step — assign it to the operator,
      move it to In Progress, start the timer. It needs its own verb: `start`
      already means the timer.
- [ ] `--assignee <person>`: a user search through
      `/rest/api/3/user/assignable/search`, refusing a name that fits several
      people (`matt` fits two on PCK).

### Specs from the agent-usage retro

Seven specs in `specs/` (local working material), in any order that keeps every
"after" below. A spec with no "after" can start now.

- [x] Free Jira Cloud site for recording, and its API token (ADR 0018). The site
      is `https://ergontest.atlassian.net`. The account's email and token go in
      `ERGON_RECORD_EMAIL` and `ERGON_RECORD_TOKEN` (`.envrc`), never in the
      repo. SCRUM is team-managed: its board is `simple`, and a custom field
      made through `/rest/api/3/field` never reaches it, so Client SOW and
      sprints live on a second, company-managed project, ERG (2026-12-09): scrum
      board 2, Client SOW `customfield_10046`, sprints 4 (active) and 5. The
      scrum template also made an undated future sprint, deleted. Since ERG
      exists, re-recording `comment-links-a-key` lists it in
      `/rest/api/3/project`.
- [x] Replay server, the first slice of `partial-failures.md`. After: the free
      site.
- [x] `local-timers.md`. A live `stop` on the free site (2026-12-07) confirmed
      Cloud keeps a Worklog's `started` to the second: an Interval started at
      `:37` was posted, and its retried `stop` found that Worklog and posted
      nothing.
- [x] `check-bodies.md`. Built the project-key cache that
      `arguments-and-results.md` shares. A live comment on the free site
      (2026-12-08) confirmed Jira renders an autolinked key as a link
      (`<a href=".../browse/SCRUM-2">`), and `ergon comments` read it back bare
      once `ergon check` had cached the project list.
- [x] `json-contract.md`. The free site now holds Epic 1 (SCRUM-5) and Task 5
      (SCRUM-6) under it, recorded as `get-issue-with-parent` and `ls-project`.
      Its Subtask 2.1 (SCRUM-4) comes back with no `parent` field at all, from
      `get` and from a search alike.
- [ ] `one-interface.md`. After: `local-timers.md`, `json-contract.md`.
- [ ] The rest of `partial-failures.md`. After: replay server,
      `one-interface.md`.
- [ ] `arguments-and-results.md`. After: the whole of `partial-failures.md`,
      `one-interface.md`.
- [ ] `tick.md`

The remaining pairs work in either order, and the later spec says what it adds:
`check-bodies.md` and `arguments-and-results.md` share the project-key cache,
and the first to land builds it. `tick.md` before `one-interface.md` leaves
`ticked` for `--json`. Each spec's "Skills made stale" list is applied to the
skills in `~/.dot` as that spec lands, not at the end.

`specs/` is gitignored, so a spec stays on the machine that wrote it. A decision
that must outlive its spec goes into an ADR, these notes or the code, never a
link to `specs/`.

### Known gaps

- A hidden Assignee reads as `null` ("Unassigned"), because `mapIssue` folds a
  nameless user object into null. ADR 0006 says it should be Absent, as the
  Reporter and a Comment's `author` are. Fixing it changes the type of
  `assignee`, which Children and `ls --json` share.
- `ergon edit --description ""` is refused by cliffy 0.25.7 with "Missing value
  for option" before the action runs, although the README says it clears the
  Description and the action would send `null`. cliffy rejects an empty string
  for every `<value:string>` option; `comment --body ""` relies on that.
- `search --status` is unchecked: Jira answers an unknown status name with no
  issues and no error, so a misspelt status reads as "nothing matched". Checking
  it needs `/rest/api/3/status`, one more request per search or a new Cache
  entry.
- Bare `ergon`, with no command, prints nothing and exits 0: the root command
  has no action.
- `ergon new --assignee none` was never run live, since that creates an issue:
  Jira accepting `assignee: null` on create is unconfirmed.
- `downloadAttachment` buffers the whole file before writing. Fine for
  screenshots and logs (a 47 MB JPEG took 5 s); the largest Attachment seen, 804
  MB on GAME-626, was not tried. Streaming to the temp file is the fix.
- `ergon log` without `--date` takes today from `toISOString()`, the UTC date,
  so just after local midnight it logs to yesterday. `stop --at` uses the local
  date.
- A write refused on the editor path loses the buffer: the temp file is removed
  when the editor closes, before the check runs.
- `ergon comment --json`, on the run that first fetches the project list, prints
  the new comment's key links explicitly: the client renders with the cache it
  read at the start of the run.
- The standup skill's In Progress rule should read "`statusSince` 7+ days and no
  comment, commit or PR in that window": `statusSince` measures time in status,
  not activity.

## Jira behaviour

What Jira does that its docs do not say, each checked against the live instance.

### Issues and search

- `/rest/api/3/search/jql` answers an unknown project key or status name with
  `{"issues":[],"isLast":true}`: no error. `ls` and `search` therefore refuse an
  undeclared `--project`.
- `GET /issue?fields=` silently omits an unknown custom field, so a wrong
  `clientSowFieldId` degrades to no inheritance rather than an error.
- `POST /rest/api/3/issue` answers `{id, key, self}` and no fields.
  `createIssue` returns `{id, key}`, and `new` prints the summary it sent. It
  used to map the answer as a full issue and print `Created PGR-2009:` with no
  summary; a hand-written test stub had returned fields, so no test caught it.
- `getIssue` sends no `fields` param, so it gets every field, `issuelinks` and
  `description` included. `SEARCH_FIELDS` leaves `issuelinks` out on purpose, so
  `ls` and `search` carry no links payload per row.
- A rich-text field is cleared with `null`; an ADF doc with empty content is
  rejected. Jira does not tell an absent Description from an empty one either,
  so `mapIssue` reports `null` for both.
- The workflows never set a resolution, so `resolution = Unresolved` matches
  every issue: use `statusCategory != Done`. `statusCategory` carries the
  category key, the part that means the same on every instance; status names are
  per instance.
- Reporter vs Creator, over the last 1,000 PCK issues: the Reporter was always
  set and named, and differed from the Creator on 23, one person filing for
  another. So the Reporter is who asks; `creator` is left out because nothing
  asks who typed an issue in.

### Changelog

- `POST /rest/api/3/changelog/bulkfetch` with `fieldIds: ["status"]`, paged by
  `nextPageToken`, gives `created` as epoch milliseconds, not the offset-bearing
  string the rest of the API sends. Hence `statusSince` is UTC ISO (`…Z`), and
  the `created` fallback is re-spelled to match. Checked against a full
  `/issue/{key}/changelog` walk on ten issues (TCCC-1, 1218 entries; PGR-643,
  3588): every instant matched.

### Links

- The link record names its ends backwards. In a `POST /rest/api/3/issueLink`
  body the `inwardIssue` reads with the type's _outward_ Phrase, so
  `{inwardIssue: A, outwardIssue: B}` on Blocks means **A blocks B**.
  Atlassian's docs call `outwardIssue` "the from issue", which is wrong.
  `createLinkBody` in `src/links.ts` is the only place that has to know.
- The per-issue view uses the opposite convention. On issue X, an `issuelinks`
  element holding the counterpart in `outwardIssue` reads "X ⟨type.outward⟩ Y",
  one holding it in `inwardIssue` reads "X ⟨type.inward⟩ Y"; exactly one is ever
  present.
- Creating a link twice answers `201` with an empty body and creates nothing,
  and no create returns a link id. `blocked-by` and `duplicates` read the
  subject's links first, so they can say "already".
- `POST /issueLink` answers `404` for five situations (linking disabled, an
  issue unviewable, no permission, a key missing, the type missing), so the
  target is read first and a mistyped key names itself.
- This instance's fourteen link types have not changed in twelve years, which is
  why commands are hardcoded per type (ADR 0005). Every Phrase is unique across
  them, so a Phrase names a type and a direction; `Relates`, `Gantt End to End`
  and `Gantt Start to Start` read the same either way.

### Comments

- A Comment's `visibility` is echoed back on update: a body-only PUT clears an
  existing restriction, which would widen who can see it, silently, on a 200.
  `jsdPublic` is ignored; there are no Service Management projects here.

### Worklogs

- There is no by-user-by-date worklog read. A day is a JQL search for issues
  carrying this author's worklogs on the date, then one worklog read per issue.
- Jira always sends a worklog's `id` and `started`, so `JiraWorklogEntry` makes
  them required; coalescing them to `""` gave an id `unlog` could never match.
- **A worklog delete does not verify the issue key** (2026-10-01):
  `DELETE /issue/PGR-1916/worklog/83101` removed a worklog on PGR-1882. So
  `requireRemovableWorklog` is the whole of the protection, and
  `tests/worklogs_test.ts` asserts no `DELETE` goes out when it refuses.
- **`adjustEstimate` defaults do not cancel across remove-then-re-log.** The
  create default subtracts with a floor at zero, the delete default adds with no
  ceiling: logging 1m on an issue with no estimate set it to 0, and removing the
  worklog set it to 60s. None of this operator's recent issues carry an
  estimate, so `unlog` sends `adjustEstimate=leave` (ADR 0011). Both worklog
  writes send `notifyUsers=false`; `worklogPath` builds both paths.

### Attachments

- `GET /rest/api/3/attachment/content/{id}` answers `303` to
  `https://api.media.atlassian.com/file/<uuid>/binary`, whose query carries its
  own token; that URL needs no `Authorization`. So fetch dropping the header on
  the cross-origin hop is harmless and the default `redirect: "follow"` is all
  `requestBytes` needs.
- The issue's `attachment` field lists every Attachment, Comment attachments
  included, in one request. Its `content` and `thumbnail` URLs need ergon's
  credentials, so `mapAttachment` drops them.

### Boards and Sprints

- PGR has no board of its own: it lives on the Unified Client Board (26) with
  PCK and ~15 other projects. PCK's own board (373) shows only Sprints board 26
  owns, and boards 26, 373 and 439 all show the PCK/PGR Sprint. Board 439 ("by
  Estimate") is not ranked, and Board order refuses it.
- Rank is one global field (`customfield_10011`). A board is read through its
  saved filter (`filter = <id>` in JQL), which keeps the v3 search and its ADF
  mapping.
- A Sprint request on a Kanban board is an error, so Sprint lookups skip boards
  by `type`. The Cache keeps no board type, so `new`'s Sprint lookups read
  boards from Jira; only the Interactive board prompt uses the Cache.
- **The Monday gap**, left alone on purpose: board 26's Sprint ends Monday 04:00
  UTC but is completed around 20:48 UTC, so the Active Sprint is last week's for
  a European working day. A "dates cover now" rule was dropped: last week's
  Sprint is still open then, a write to it succeeds, and completing it carries
  unfinished issues over. Only a closed Sprint fails, and nothing ergon reads
  live can name one.
- Sprint names are capped at 30 characters (`Estimated but not yet in a Spr`).
  `ergon sprints` ignores `sprintBoardId`, as a numeric `--sprint` writes
  regardless of board config.

## Design choices

Choices too small for an ADR, and the reason for each.

### Commands and state

- Every command lives in `src/commands/<name>/mod.ts`; a module only one command
  uses sits beside it (`edit/fields.ts`, `new/issue.ts`). Tests stay flat in
  `tests/`.
- Commands that switch _to_ an issue (`new`, `start`, `log`) write
  `state.lastIssueKey`; commands that act _on_ one (`edit`, `move`,
  `blocked-by`, `duplicates`) only read it. A Non-interactive `new` writes no
  other Remembered state (ADR 0001); `rememberCreated` decides it.
- `ergon labels` and `ergon client-sows` bypass the Cache: it has no expiry, and
  a discovery command answering from stale data cannot say it is stale.
  `client-sows` takes the project positionally and never reads
  `state.lastProject`.
- The stale-Interval warning runs in `main`, after the command, and not on a
  usage error. cliffy 0.25.7 has no hook after argument parsing (no
  `globalAction`; an action is a private field), so the alternative was wrapping
  every command's action. Running after the command also means a `stop --at`
  that just closed the stale Interval does not warn about it.
- An Interval's file is written to a `Deno.makeTempFile` in the Ledger and
  `Deno.link`ed to `<KEY>.json`. `link` fails atomically when the name exists,
  so of two simultaneous `start`s only one opens the Interval, and a crash
  leaves a scratch file without `.json`, never half an Interval.
- A mutation gets `--json` only when it mints an id the caller must then name:
  `comment` does, `edit` does not, since the caller already holds every value it
  rewrites.
- `--json` on `client-sows` narrows options to `{id, value}`, dropping Jira's
  `disabled`, so the shape stays a contract.
- `children` on `get` is one `parent = KEY ORDER BY key ASC` search, Direct
  Children only. `reporter` on `get` costs no request; `ls` does not fetch it,
  so it is Absent there.
- Plain `ergon get` prints the Description whole, last, unindented: indenting
  would corrupt code blocks and nested lists when copied out. It is the raw
  markdown `--json` carries, so the two never disagree; a Degraded body is named
  in a `degraded:` header field.
- The `unlog` receipt carries `YYYY-MM-DD HH:MM`, not just a time, because
  `ergon log` defaults `--date` to today and a correction may be for another
  day.
- Help and usage errors are plain for captured output:
  `.help({ colors: false })` and `.throwErrors()` on the root command. Without
  `throwErrors`, cliffy prints the full help to stdout before the error line.
  cliffy's `--version` colours unconditionally, so `versionOption` replaces it.

### `ergon new`

- `new` is wiring around `fileNewIssue(draft, deps)` in
  `src/commands/new/issue.ts`, where every precedence chain lives. It reaches
  out through a Prompter (`prompter.ts`: cliffy, a Non-interactive one that
  rejects every method, a scripted one in tests) and the `NewIssueJira` port
  (`jira.ts`), with the Cache read-through in the `CachedJira` decorator.
- It takes the _uncached_ port plus `useCache` and builds `CachedJira` itself:
  it needs the decorator's Cache for the next state, and Sprint lookups read
  past the Cache. The cliffy `__none__` sentinels stay inside the Prompter
  adapter; "None" comes back as `undefined`.
- Flag parsing shared with `edit` lives in `src/flags.ts`; `parseSprint` and
  `SprintTarget` in `src/sprint.ts`.
- `tests/new_issue_test.ts` asserts only the `createIssue` payload, the next
  state and which Prompter methods were asked.

### Rich text

ADR 0010 makes markdown ergon's rich-text format, with `toAdf` and `renderAdf`
inverse over the Expressible set.

- `renderAdf` joins blocks with a blank line: under CommonMark two paragraphs
  one newline apart are one paragraph.
- An unknown ADF node is named in `degraded` and recursed into, inline or block
  by its children, so a future Jira node keeps its text.
- The Replacement guard is the round trip itself, not a table of node types: a
  table with merged cells holds only Expressible types and would lose `colspan`.
  Sameness is directional containment, with adjacent text runs coalesced, mark
  arrays compared unordered, and Jira-minted `localId` stripped.
- Adjacent lists alternate their marker (`-` then `*`, `1.` then `1)`), or two
  lists read back as one.
- Markdown cannot express two emphasised runs side by side, nor an emphasised
  run with punctuation at its edge against a letter. The guard refuses to
  rewrite those, the safe direction.
- An empty paragraph is dropped both ways rather than refused: markdown cannot
  spell one, and the Jira UI produces them constantly.
- `toAdf` mints `localId` for task lists and items, because Jira's validator
  wants one present.
- `toAdf` normalises trailing newlines, and blank input gives a zero-block doc,
  so commands turn blank inline text into no description at all.
- A Worklog carries `descriptionDegraded`, like an issue and a Comment: the
  `unlog` receipt is what a re-log is typed from (ADR 0011).
- `readRichText(flags, readStdin?)` in `src/text_source.ts` is the one call that
  plans the Source, reads it and checks it, returning a `Draft` (text plus the
  label a Finding names it by). A non-Replacement is checked whole there; a
  Replacement only for what is not Expressible, and `assertReplaceable` checks
  its Suspect matches once the current content is fetched. A cliffy prompt on a
  piped stdin hangs rather than failing, so a run without a terminal is
  Non-interactive (ADR 0014, `isInteractive`).
- `src/check.ts` holds the Findings. `checkDraft` runs the same conversion walk
  as `toAdf`, which records every refusal at its mdast node instead of throwing
  on the first, plus a registry of Suspect detectors. `waiveExisting` is
  separate from it because "no current content" and "empty current content"
  waive the same nothing, and one function with an optional current left a
  branch no test could tell apart.
- Wiki markup is matched on a block's text runs joined together (so `{{**x**}}`
  is caught), with code spans joined as U+FFFC so they break a match. A position
  maps a run's value back to the source past escapes and container prefixes; an
  entity reference (`&amp;`) before a match still shifts its column.
- A soft wrap is a space (CommonMark), whether it was `\n`, `\r\n` or `\r`:
  mdast keeps the line ending in the text value.
- A `~` is escaped only when strikethrough could form in its paragraph, judged
  by micromark's own rule (`_open`/`_close` in
  `micromark-extension-gfm-strikethrough`) on every run of one or two tildes,
  with node edges counted as unknown; any struck text in the paragraph escapes
  every tilde. A run of three or more at a line start is a fence, so every tilde
  in it is escaped: micromark lets a run after one escaped tilde open
  strikethrough again.
- Autolinking is an ADF pass (`linkKeys`) over text with no link or code mark,
  outside code blocks. The same pass runs on the original in `canReplace`, so a
  bare key written in the Jira UI, which ergon would now link, does not block a
  Replacement. Readback (`unlinkKeys`) writes a key link bare only when the bare
  key would be linked again: not when a neighbouring word character would join
  it.
- The project-key cache is `~/.config/ergon/cache/project-keys.json`, next to
  the config. `GET /rest/api/3/project` answered the free site's projects as one
  unpaginated array; ergon reads only each `key`.
- `src/editor.ts` holds the `$EDITOR` buffer `edit` and `comment` share.

### Files

- A download's temp file is `<final path>.<ms>.tmp`, as `saveState` does, not
  `Deno.makeTempFile`: that creates the file `0600`, and the mode survives the
  rename.

## Tooling

### Checks and lint

- `deno.json` excludes `.claude/` because `deno test` otherwise runs the tests
  of every worktree under `.claude/worktrees/`.
- Its extra `deno lint` rules were each proven to fire on a planted violation,
  because `deno lint` accepts a misspelt rule name in silence. Left off on
  purpose: `no-console` (a CLI prints), `no-await-in-loop` (sequential API calls
  are deliberate), `no-boolean-literal-for-arguments` and `prefer-ascii` (many
  hits, little value). `exactOptionalPropertyTypes` and
  `noPropertyAccessFromIndexSignature` stay off for the same reason.
- `noUncheckedIndexedAccess` is on; tests reach a single result through `only()`
  and `itemAt()` in `tests/only.ts`, which fail where `list[0]?.x` would quietly
  compare `undefined`.
- `lint/atomic-write.ts` (`ergon/atomic-write`) reports a `Deno.writeFile` or
  `Deno.writeTextFile` under `src/` unless the same function `Deno.rename`s the
  variable it wrote, or got it from `Deno.makeTempFile`. It is a heuristic on
  variable names, not data flow.
- oxlint runs type-aware (`deno task lint:ox`) for the promise rules `deno lint`
  lacks. tsgolint reads only a file named `tsconfig.json`, so the root one
  exists for oxlint alone. Without Deno's types it misses a floating `Deno.*`
  call, so the task regenerates `.deno-types.d.ts` each run. Import-map and
  `npm:` specifiers stay unresolved, so values typed by cliffy or mdast are
  invisible to it.
- CI runs the tests once, under coverage, through `deno task coverage:check`.
  Raise its two thresholds in `deno.json` as coverage grows, keeping a point of
  slack.
- `deno test --coverage` exports `DENO_COVERAGE_DIR`, and a spawned ergon that
  inherits it adds its own coverage, but only when it exits without `Deno.exit`.
  `spawnErgon` drops the variable, so the floors measure the test process alone:
  the first replay that exited cleanly pulled every command module in and
  dropped lines from 70% to 61.5%.

### Comment check

`lint/no-comments.ts` is kept out of `deno.json`, which would fail plain
`deno lint` on the comments that predate it. `scripts/check-comments.ts` lints
the staged (or `HEAD`) copy of each changed file in a temp dir and keeps hits on
added lines:

- `deno lint` skips a whole file whose `deno-lint-ignore-file` is bare or names
  the rule, plugin rules included, so the copy spells it `deno-lint-ignore-FILE`
  and the rule matches directives case-insensitively.
- `Deno.lint.runPlugin` works only under `deno test`, so the check runs
  `deno lint --json` as a subprocess.
- Diffs use `--no-renames`, so moved code counts as added. CI diffs against the
  push's `before` or the PR's base, since work also lands on `develop` without a
  PR.

### Mutation testing

StrykerJS 10 under Deno, through its command runner (ADR 0020).

- **Concurrency is half the cores, and it matters.** At Stryker's default, the
  parallel `deno test` runs starve each other past the timeout, and Stryker
  counts a timeout as a kill: the first full run scored 98% with 552 timeouts,
  the same code 80% with one. Hence `mutate:diff` fails on a timeout.
- The first full run (2026-11-24): 80.2%, 339 survivors, 11m45s on 9 workers.
  About 0.64 mutants per line and a second per mutant, so the hook's three
  minutes cover about 250 changed lines.
- `"nodeModulesDir": "auto"` lets Stryker run under Deno at all: plugin
  discovery reads a directory that exists only in a `node_modules/` layout.
- `tsconfigFile` names a missing file on purpose: Stryker rewrites a
  `tsconfig.json` it finds, which needs the `typescript` package.
- `scripts/mutate.ts` drives `StrykerCli`, not `runMutationTest()`, whose
  promise never settles under Deno because Stryker's logging server never
  finishes closing.
- `.stryker-tmp/` is excluded in `deno.json`, or `deno test` runs the sandbox's
  copy of every test too.
- `.direnv` is in Stryker's `ignorePatterns`: Stryker copies every file it does
  not ignore into its sandbox, and fails (`EISDIR`) on the flake-input links
  there, which point at store directories.
- Error-message literals are not mutated (`scripts/stryker-error-messages.ts`):
  which error is thrown is behaviour, the sentence is not. A message built in a
  `super(…)` call is still mutated.
- Killing `deno task mutate` at the hook's limit leaves `.stryker-tmp/` behind,
  which `mutate:diff` then removes.
- A spawned test ergon gets an empty stdin, not the runner's. A mutant that made
  it read stdin used to hang until Stryker's timeout, which `mutate:diff`
  reports as a failure; now it fails at once and counts as killed.
- An index loop or a `while` condition turns into an infinite loop under
  mutation, which reports as a Timeout. Write such a walk as a `reduce` or a
  regex search.

### Replay server

ADR 0018's replay server and recorder, in `tests/replay/`.

- `deno task record <name> <ergon arguments…>` runs the command against the free
  site and writes `tests/replay/scenarios/<name>.json`.
  `deno task record <name>` re-records from the scenario's `liveCommand`. Both
  need `ERGON_RECORD_EMAIL` and `ERGON_RECORD_TOKEN`. Re-recording `get-issue`
  unchanged gives a byte-identical file.
- Before writing, the recorder replays the scenario. It fails on a request the
  replay cannot answer and on an exit code that differs from the live run's, and
  refuses a scenario still holding the account's email, id, name or avatar, or
  the site's host. It will not re-record a `handEdited` scenario.
- `command` holds placeholders and `liveCommand` the real arguments, because an
  issue key replays as its rank among the scenario's keys, not its number.
- Replay is strict in order, yet `getIssue` sends its three requests at once.
  They arrived in recorded order in 264 of 264 replays, up to 16 at once under
  CPU load. A fault on any but the last leaves it due while the next arrives,
  which fails as out of order, so failure tests on `get` need requests that
  overlapped in the recording accepted in any order. Other `Promise.all`s fan
  out per board (`sprint.ts`, `board_order.ts`), per issue (`worklogs.ts`) and
  in `removeWorklog`.
- Only Jira's platform datetimes (`2026-11-30T17:33:48.031+0100`) become
  `{{time:N}}`. Agile's `Z` datetimes and bulkfetch's epoch-millisecond
  `created` stay real, so a replayed issue's dates fall on 2026-01-01 while its
  Transitions and Sprints keep theirs. `timeZone` in user objects stays too.
- An id is an `id` field of five or more digits, replaced wherever it appears in
  text. One that ergon sends as a JSON number would stay real while its source
  was renumbered, and the recorder's self-check would fail on it.
- Replays run ergon with `TZ=UTC`, so a local day prints the same everywhere. A
  command whose requests carry today's date, such as `log` with no date, cannot
  replay until its test can fix the date.
- The recorder replaces its own proxy URL with the site's in a request body
  before forwarding and recording it, since ergon now writes its base URL into
  an autolinked key's `href`.
- A truncation errors its stream one macrotask after enqueuing half the body.
  Erroring in the same turn aborts the connection before Deno.serve writes the
  status, and fetch sees a drop.
- `tests/run_ergon.ts` gives each spawned ergon a temp `HOME` and the real
  `DENO_DIR`. Deno keeps its module cache under `HOME`, so a fresh one alone
  downloads every dependency again.

### In the Claude sandbox

- Stryker needs `~/Library/Caches/deno` writable for its first download.
- `deno coverage` reports "Missing transpiled source code" because the default
  `DENO_DIR` is read-only; a copy of its `remote/` and `npm/` under `$TMPDIR`,
  named by `DENO_DIR`, works.
