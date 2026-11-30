# A running Interval is local

An open Interval lives in a Ledger on the machine that started it: one file per
Interval under `~/.config/ergon/timers/`. `ergon stop` posts it to Jira as a
Worklog right away and then deletes the file. Clockwork drops out of ergon
completely. This supersedes the clause in
[ADR 0008](./0008-jira-is-the-record-of-logged-time.md) that kept Clockwork as
the source for the running timer. The rest of ADR 0008 still holds: Jira is
where a day is read from, and it is now where all of a day is written to as
well.

Clockwork allows one running timer per user, so parallel agent sessions shared
it. A keyless `stop` in one session stopped another session's timer. Local state
drifted from Clockwork, so `status` reported a timer Clockwork had already
stopped, and `stop` then failed with a 422. Clockwork also capped runaway timers
without saying so: a timer left running from Friday 16:38 to Monday logged 1h
41m. Seven wrapups rebuilt days by hand with unlog and log. None of that is
fixable from ergon's side of Clockwork's API, and a timer is not a Worklog until
it stops, so Jira cannot hold one either. The running state has to be ergon's
own.

Posting happens on `stop` and not at the end of the day. Only Intervals still
running are local, so nothing finished can be lost with the machine, and a
skipped wrapup loses nothing.

Rejected: a shared Ledger in a synced folder, such as an Obsidian vault, so that
every machine and the phone see one set of timers. The sync resolves concurrent
edits badly. It would need a host per file, a hand-stop field, sync-lag rules,
and a guard against two machines posting one Interval. That is machinery to get
wrong, all to avoid a reconciliation the wrapup already does from Jira, which
sees every machine's Worklogs. Each machine keeps its own Ledger, and none sees
another's.

Rejected: an Owner per Interval, so a keyless `stop` only touches the starting
session's Interval. Session identity is fragile: `/clear`, resumed days,
subagents and other agent CLIs all break it. Stopping across sessions is also
normal, as in wrapup and follow-up. The key names the Interval instead, and a
keyless `stop` refuses in a Non-interactive run once anything is open.

## Consequences

Several Intervals can be open at once on one machine, one per issue. Parallel
sessions on different issues produce overlapping Worklogs. ergon does not
apportion them; the wrapup skill does.

Two machines can each have an Interval open on the same issue, and each posts
its own. `stop` checks Jira for an identical Worklog before posting, but that
guards against one machine's own retry (a post that succeeded followed by a
delete that failed), not against two machines.

An Interval opened before today is never posted blind. `stop` refuses it until
it is given an end time, which replaces Clockwork's silent cap with an explicit
answer.

ergon no longer needs Clockwork credentials, and its config stops requiring
them.
