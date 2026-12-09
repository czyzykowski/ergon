---
name: verify-ergon
description: Drive a freshly built ergon CLI against the free Jira test site and capture proof of what it did. Use when verifying an ergon command end to end, proving a change works for a real user, or reproducing a CLI bug against live Jira.
---

# Verify ergon

ergon's surface is the `ergon` CLI (plain stdout/stderr/exit codes, `--json`, and cliffy prompts at a terminal). Its only external system is Jira. Verification runs the compiled binary, as the user runs it, against the free Jira Cloud site `https://ergontest.atlassian.net` (projects `SCRUM` and `ERG`, see the feature map), which exists only for ergon's testing ([ADR 0018](../../../docs/adr/0018-jiras-answers-in-tests-are-recorded-not-written.md)). Writes there are fine; the user's real Jira and real `~/.config/ergon` are never touched.

Every step goes through one helper, run from the repo root:

```sh
V=.claude/skills/verify-ergon/scripts/ergon-verify
```

It needs `ERGON_RECORD_EMAIL` and `ERGON_RECORD_TOKEN` in the environment (the repo's `.envrc` sets them), `deno`, `tmux`, `curl`.

## Launch

```sh
RUN=$($V setup)      # compiles src/ to a private binary; prints the run id
$V doctor "$RUN"     # every line "ok", exit 0 = ready
```

A run is a directory `$TMPDIR/ergon-verify/$RUN/` holding the binary, its own `HOME` (config pointing only at the free site, empty Ledger, empty Cache), and shims for `open`/`xdg-open` that log the URL to `opened.log` instead of opening a browser. Shell state does not carry between Bash calls, so pass `$RUN` literally in each call. Runs are isolated, so parallel runs are safe; still, drive only a run you created.

Ready means `doctor` exits 0: its last check runs `ergon labels` against the site, which proves the binary, config and credentials together.

## Doctor

`$V doctor RUN` is read-only. It checks credentials, that the binary runs, that the config names only the free site, that HOME is the run's own, that the shims exist, that the build still matches `src/` (a `FAIL build is stale` means you edited code since `setup`: run `setup` again for a new run), and that ergon authenticates. It also reports the run's tmux session and open Intervals. Run it first, and again whenever output looks wrong.

## Drive

Non-interactive (the agent path, and how scripts use ergon). stdin is `/dev/null` unless given, so ergon sees no terminal and is Non-interactive ([ADR 0014](../../../docs/adr/0014-a-run-without-a-terminal-is-non-interactive.md)):

```sh
$V run "$RUN" -- get SCRUM-6 --json
$V run "$RUN" --stdin body.md -- comment SCRUM-1 --body -
```

It prints the command, stdout, stderr and exit code, and always exits 0 itself; read the `--- exit N` line.

Interactive (prompts, pickers), through tmux at 160x48:

```sh
$V tty "$RUN" -- new "Fix login"          # starts ergon in tmux session ergon-verify-$RUN
$V wait "$RUN" 'Epic'                     # block until the screen shows a regex (15s default)
$V screen "$RUN" epic-prompt              # capture the screen into evidence
$V keys "$RUN" Down Enter                 # tmux send-keys names: Enter, Down, Escape, C-c, or literal text
$V wait "$RUN" 'ergon exited'             # the pane prints "[ergon exited N]" when ergon ends
```

Second view of Jira, bypassing ergon, for side effects:

```sh
$V jira "$RUN" GET '/rest/api/3/issue/SCRUM-1/comment'
$V jira "$RUN" DELETE '/rest/api/3/issue/SCRUM-1/comment/10042'
```

Only `GET` and `DELETE` on `/rest/...` of the free site. Use `ergon <command> --help` for flags and `--json` fields; it is the source of truth.

## Evidence

Every `run`, `screen` and `jira` writes numbered files to `.scratch/verify-ergon/$RUN/` in the repo (gitignored): `NNN-<label>.cmd`, `.stdin`, `.out`, `.err`, `.code`, `.screen.txt`, plus `build.txt` (commit and source hash of the binary) and, after cleanup, `opened.log`. `jira` output carries the site account's email and id: quote from evidence in summaries, never copy it into committed files or replay scenarios.

A proof:

- Exercises the real user path: the compiled binary, real flags, real Jira. Never `deno run` of internals or the replay server.
- Captures the action and the resulting state: the write command, then a separate read of the result.
- Verifies the side effect from a second view: `$V jira GET` for anything ergon writes to Jira, the run's `home/.config/ergon/` for local state (Ledger in `timers/`, `state.json`, `cache/`), `opened.log` for `ergon open`.
- Covers every entry point the feature map lists for the feature, or reports the skipped ones as skipped.

## Cleanup

```sh
$V cleanup "$RUN"
```

Kills the run's tmux session, notes any open Intervals it discards, and removes `$TMPDIR/ergon-verify/$RUN/`. Evidence in `.scratch/verify-ergon/$RUN/` stays. Run it after every run, failed ones included.

Jira-side state is yours to restore: delete comments, worklogs and links you added (through ergon where it can, `ergon unlog`, or `$V jira DELETE`), and delete issues you created with `$V jira "$RUN" DELETE /rest/api/3/issue/SCRUM-N`. Leave SCRUM-1 to SCRUM-6 in place: the replay scenarios were recorded from them.

## Feature map

[`features/README.md`](features/README.md) indexes the user-facing features, one recipe each. Read it before driving a feature.
