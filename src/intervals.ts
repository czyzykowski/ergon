import {
  formatJiraDate,
  type JiraWorklogEntry,
  type JiraWorklogResponse,
  type StartedWindow,
  type WorklogInput,
} from "./api/jira.ts";
import { localDay } from "./dates.ts";
import { join } from "path/mod.ts";
import { type Interval, listIntervals, resolveLedgerPath } from "./ledger.ts";
import { formatDuration } from "./worklogs.ts";

const SHORTEST_LOGGED_SECONDS = 60;
const POSTED_WORKLOG_WINDOW_MS = 60_000;

export interface IntervalJira {
  getMyAccountId(): Promise<string>;
  listIssueWorklogs(
    issueKey: string,
    started: StartedWindow,
  ): Promise<JiraWorklogEntry[]>;
  addWorklog(input: WorklogInput): Promise<JiraWorklogResponse>;
}

export interface IntervalCloser {
  closeInterval(issueKey: string): Promise<void>;
  intervalPath(issueKey: string): string;
}

export type EndTime =
  | { kind: "end"; end: Date }
  | { kind: "refused"; reason: string };

type Posted =
  | { kind: "logged"; worklogId: string; seconds: number }
  | { kind: "alreadyLogged"; worklogId: string };

export type StopOutcome =
  | { kind: "discarded" }
  | Posted
  | { kind: "loggedButFileKept"; worklogId: string; path: string }
  | { kind: "failed"; error: string };

export interface StopReport {
  line: string;
  warning?: string;
  stayedOpen: boolean;
}

export function isStale(interval: Interval, now: Date): boolean {
  return localDay(new Date(interval.startedAt)) < localDay(now);
}

export function runningSince(interval: Interval, now: Date): string {
  const start = new Date(interval.startedAt);
  const time = start.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  });

  if (!isStale(interval, now)) return time;

  return `${start.toLocaleDateString("en-GB", { weekday: "short" })} ${time}`;
}

export function elapsedSeconds(interval: Interval, until: Date): number {
  return Math.floor((until.getTime() - Date.parse(interval.startedAt)) / 1000);
}

export function resolveEnd(
  interval: Interval,
  now: Date,
  at?: string,
): EndTime {
  const { issueKey } = interval;

  if (at === undefined) {
    if (isStale(interval, now)) {
      return refused(
        `${issueKey} has been running since ${
          runningSince(interval, now)
        }; pass --at HH:MM to say when it stopped`,
      );
    }

    return { kind: "end", end: now };
  }

  const time = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(at);
  if (!time) return refused(`--at ${at} is not a time; give it as HH:MM`);

  const start = new Date(interval.startedAt);
  const end = new Date(
    start.getFullYear(),
    start.getMonth(),
    start.getDate(),
    Number(time[1]),
    Number(time[2]),
  );

  if (end <= start) {
    return refused(
      `--at ${at} is not after ${issueKey} started, at ${
        runningSince(interval, now)
      }`,
    );
  }

  if (end > now) return refused(`--at ${at} is in the future`);

  return { kind: "end", end };
}

export function findPostedWorklog(
  entries: readonly JiraWorklogEntry[],
  accountId: string,
  interval: Interval,
): JiraWorklogEntry | undefined {
  const second = wholeSecond(interval.startedAt);

  return entries.find((entry) =>
    entry.author?.accountId === accountId &&
    wholeSecond(entry.started) === second
  );
}

export async function stopInterval(
  interval: Interval,
  end: Date,
  jira: IntervalJira,
  ledger: IntervalCloser,
): Promise<StopOutcome> {
  const seconds = elapsedSeconds(interval, end);
  let posted: Posted | undefined;

  try {
    if (seconds >= SHORTEST_LOGGED_SECONDS) {
      posted = await postOnce(interval, seconds, jira);
    }
  } catch (error) {
    return failed(error);
  }

  try {
    await ledger.closeInterval(interval.issueKey);
  } catch (error) {
    if (!posted) return failed(error);

    return {
      kind: "loggedButFileKept",
      worklogId: posted.worklogId,
      path: ledger.intervalPath(interval.issueKey),
    };
  }

  return posted ?? { kind: "discarded" };
}

export function reportStop(issueKey: string, outcome: StopOutcome): StopReport {
  switch (outcome.kind) {
    case "discarded":
      return {
        line: `${issueKey} ran under a minute; not logged`,
        stayedOpen: false,
      };
    case "logged":
      return {
        line: `Logged ${
          formatDuration(outcome.seconds)
        } on ${issueKey} (${outcome.worklogId})`,
        stayedOpen: false,
      };
    case "alreadyLogged":
      return {
        line: `${issueKey} was already logged (${outcome.worklogId})`,
        stayedOpen: false,
      };
    case "loggedButFileKept":
      return {
        line: `${issueKey} was logged (${outcome.worklogId})`,
        warning: `warning: could not delete ${outcome.path}; ` +
          `the next stop of ${issueKey} finds the Worklog and only deletes it`,
        stayedOpen: false,
      };
    case "failed":
      return {
        line: `${issueKey} is still running: ${outcome.error}`,
        stayedOpen: true,
      };
  }
}

export async function stopIntervals(
  intervals: readonly Interval[],
  now: Date,
  at: string | undefined,
  jira: IntervalJira,
  ledger: IntervalCloser,
): Promise<StopReport[]> {
  const reports: StopReport[] = [];

  for (const interval of intervals) {
    const end = resolveEnd(interval, now, at);

    if (end.kind === "refused") {
      reports.push({ line: end.reason, stayedOpen: true });
      continue;
    }

    const outcome = await stopInterval(interval, end.end, jira, ledger);
    reports.push(reportStop(interval.issueKey, outcome));
  }

  return reports;
}

export async function ledgerWarnings(
  now: Date,
  baseDir?: string,
): Promise<string[]> {
  try {
    const { intervals, unreadable } = await listIntervals(baseDir);

    return [
      ...unreadable.map((name) =>
        `warning: ${
          join(resolveLedgerPath(baseDir), name)
        } is not an Interval; skipped`
      ),
      ...intervals.filter((interval) => isStale(interval, now)).map(
        (interval) =>
          `warning: ${interval.issueKey} has been running since ${
            runningSince(interval, now)
          }; stop it with --at HH:MM`,
      ),
    ];
  } catch (error) {
    return [
      `warning: cannot read the Ledger at ${resolveLedgerPath(baseDir)}: ${
        messageOf(error)
      }`,
    ];
  }
}

async function postOnce(
  interval: Interval,
  seconds: number,
  jira: IntervalJira,
): Promise<Posted> {
  const started = Date.parse(interval.startedAt);
  const [accountId, entries] = await Promise.all([
    jira.getMyAccountId(),
    jira.listIssueWorklogs(interval.issueKey, {
      startedAfter: started - POSTED_WORKLOG_WINDOW_MS,
      startedBefore: started + POSTED_WORKLOG_WINDOW_MS,
    }),
  ]);
  const already = findPostedWorklog(entries, accountId, interval);

  if (already) return { kind: "alreadyLogged", worklogId: already.id };

  const worklog = await jira.addWorklog({
    issueKey: interval.issueKey,
    timeSpentSeconds: seconds,
    startedAt: formatJiraDate(new Date(started)),
  });

  return { kind: "logged", worklogId: worklog.id, seconds };
}

function wholeSecond(timestamp: string): number {
  return Math.floor(Date.parse(timestamp) / 1000);
}

function refused(reason: string): EndTime {
  return { kind: "refused", reason };
}

function failed(error: unknown): StopOutcome {
  return { kind: "failed", error: messageOf(error) };
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
