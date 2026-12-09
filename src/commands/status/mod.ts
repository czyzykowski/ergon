import type { Command } from "cliffy/command/mod.ts";
import { JiraClient } from "../../api/jira.ts";
import { loadConfig } from "../../config.ts";
import { today } from "../../dates.ts";
import { elapsedSeconds, isStale, runningSince } from "../../intervals.ts";
import type { JsonField } from "../../json_fields.ts";
import { withJsonFields } from "../../json_help.ts";
import { type Interval, listIntervals } from "../../ledger.ts";
import { formatDuration, readDay, totalSeconds } from "../../worklogs.ts";

export interface IntervalStatus extends Interval {
  summary: string;
  elapsedSeconds: number;
}

export interface StatusOutput {
  intervals: IntervalStatus[];
  todaySeconds: number;
  todayFormatted: string;
}

export const STATUS_JSON_FIELDS: readonly JsonField[] = [
  {
    key: "intervals",
    type: "Interval[]",
    meaning: "Every open Interval on this machine.",
    fields: [
      { key: "issueKey", type: "string" },
      {
        key: "summary",
        type: "string",
        meaning: "The issue's summary; empty when Jira did not give it.",
      },
      { key: "startedAt", type: "string", meaning: "An ISO instant." },
      { key: "elapsedSeconds", type: "number" },
    ],
  },
  {
    key: "todaySeconds",
    type: "number",
    meaning: "Time ergon's Jira account logged today, in seconds.",
  },
  {
    key: "todayFormatted",
    type: "string",
    meaning: "todaySeconds as a duration, such as 1h 30m.",
  },
];

export function registerStatusCommand(program: Command): void {
  program
    .command("status")
    .description("Show the open Intervals and today's logged total.")
    .option("--json", "Output JSON")
    .help(withJsonFields({ kind: "record", fields: STATUS_JSON_FIELDS }))
    .action(async (options) => {
      const config = await loadConfig();
      const jira = new JiraClient(config.jira, config.defaults?.projects);
      const now = new Date();
      const { intervals } = await listIntervals();

      const [summaries, day] = await Promise.all([
        summariesOf(jira, intervals),
        readDay(jira, today()),
      ]);
      const output = statusOutput(
        intervals,
        summaries,
        totalSeconds(day),
        now,
      );

      if (options.json) {
        console.log(JSON.stringify(output, null, 2));
        return;
      }

      console.log(renderStatus(output, now));
    });
}

export function statusOutput(
  intervals: readonly Interval[],
  summaries: ReadonlyMap<string, string>,
  todaySeconds: number,
  now: Date,
): StatusOutput {
  return {
    intervals: intervals.map((interval) => ({
      issueKey: interval.issueKey,
      summary: summaries.get(interval.issueKey) ?? "",
      startedAt: interval.startedAt,
      elapsedSeconds: elapsedSeconds(interval, now),
    })),
    todaySeconds,
    todayFormatted: formatDuration(todaySeconds),
  };
}

export function renderStatus(output: StatusOutput, now: Date): string {
  const running = output.intervals.map((interval) => {
    const summary = interval.summary.trim();
    const label = summary ? ` ${summary}` : "";
    const since = isStale(interval, now)
      ? ` (since ${runningSince(interval, now)})`
      : "";

    return `${interval.issueKey}${label} — ${
      formatDuration(interval.elapsedSeconds)
    }${since}`;
  });

  return [
    ...(running.length > 0 ? running : ["Timer: none"]),
    `Today: ${output.todayFormatted}`,
  ].join("\n");
}

async function summariesOf(
  jira: JiraClient,
  intervals: readonly Interval[],
): Promise<Map<string, string>> {
  if (intervals.length === 0) return new Map();

  const keys = intervals.map((interval) => interval.issueKey);
  const issues = await jira.search(`key in (${keys.join(", ")})`, keys.length);

  return new Map(issues.map((issue) => [issue.key, issue.summary]));
}
