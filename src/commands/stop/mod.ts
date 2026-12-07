import type { Command } from "cliffy/command/mod.ts";
import { Select } from "cliffy/prompt/mod.ts";
import { JiraClient } from "../../api/jira.ts";
import { loadConfig } from "../../config.ts";
import { isInteractive } from "../../interactive.ts";
import { runningSince, stopIntervals } from "../../intervals.ts";
import {
  closeInterval,
  type Interval,
  intervalPath,
  listIntervals,
  readInterval,
} from "../../ledger.ts";

interface StopOptions {
  at?: string;
  all?: boolean;
}

export function registerStopCommand(program: Command): void {
  program
    .command("stop [issueKey:string]")
    .description("Stop an Interval and log it to Jira as a Worklog.")
    .option(
      "--at <time:string>",
      "When it stopped (HH:MM), on the day it started",
    )
    .option("--all", "Stop every open Interval")
    .action(async (options: StopOptions, typedKey?: string) => {
      const issueKey = typedKey?.toUpperCase();
      const now = new Date();
      const intervals = await chooseIntervals(options, issueKey, now);

      if (intervals.length === 0) {
        console.log(issueKey ? `${issueKey} not running` : "not running");
        return;
      }

      const config = await loadConfig();
      const jira = new JiraClient(config.jira, config.defaults?.projects);
      const reports = await stopIntervals(intervals, now, options.at, jira, {
        closeInterval,
        intervalPath,
      });

      for (const report of reports) {
        if (!report.stayedOpen) console.log(report.line);
        if (report.warning) console.error(report.warning);
      }

      const stillRunning = reports.filter((report) => report.stayedOpen);
      if (stillRunning.length > 0) {
        throw new Error(stillRunning.map((report) => report.line).join("\n"));
      }
    });
}

async function chooseIntervals(
  options: StopOptions,
  issueKey: string | undefined,
  now: Date,
): Promise<Interval[]> {
  if (options.all) {
    if (issueKey) throw new Error("Pass an issue key or --all, not both.");
    if (options.at) {
      throw new Error("--at needs an issue key; it cannot apply to --all.");
    }

    return (await listIntervals()).intervals;
  }

  if (issueKey) {
    const interval = await readInterval(issueKey);
    return interval ? [interval] : [];
  }

  const { intervals } = await listIntervals();
  if (intervals.length === 0) return [];

  if (!isInteractive()) {
    throw new Error(
      [
        "Name the Interval to stop: pass its issue key, or --all. Running:",
        ...intervals.map((interval) => `  ${describe(interval, now)}`),
      ].join("\n"),
    );
  }

  if (intervals.length === 1) return intervals;

  const chosen = await Select.prompt({
    message: "Stop which Interval?",
    options: intervals.map((interval) => ({
      name: describe(interval, now),
      value: interval.issueKey,
    })),
  });

  return intervals.filter((interval) => interval.issueKey === chosen);
}

function describe(interval: Interval, now: Date): string {
  return `${interval.issueKey} since ${runningSince(interval, now)}`;
}
