import type { Command } from "cliffy/command/mod.ts";
import { formatJiraDate, JiraClient } from "../../api/jira.ts";
import type { SuspectRule } from "../../check.ts";
import { loadConfig } from "../../config.ts";
import { toLinkedAdf } from "../../project_keys.ts";
import { loadState, saveState } from "../../state.ts";
import { omitIfBlank, readRichText } from "../../text_source.ts";
import { ALLOW_HELP, SUSPECT_RULE_TYPE } from "../check/mod.ts";

interface LogOptions {
  date?: string;
  description?: string;
  allow?: SuspectRule[];
  time?: string;
}

export function registerLogCommand(program: Command): void {
  program
    .command("log <issueKey:string> <duration:string>")
    .description("Log time to an issue without starting a timer.")
    .option("--date <date:string>", "Start date in YYYY-MM-DD format")
    .option(
      "--description <description:string>",
      "Worklog description, or '-' to read it from stdin",
    )
    .type("rule", SUSPECT_RULE_TYPE)
    .option("--allow <rule:rule>", ALLOW_HELP, { collect: true })
    .option("--time <time:string>", "Start time (HH:MM), used with --date")
    .action(async (options: LogOptions, issueKey: string, duration: string) => {
      const config = await loadConfig();
      const jira = new JiraClient(config.jira, config.defaults?.projects);
      const state = await loadState();

      const timeSpentSeconds = parseDuration(duration);
      const startedAt = resolveStartedAt(options.date, options.time);

      // `log` never prompts, so stdin is never contended here and needs no
      // path flag either: `--description - < note.md` already reads a file.
      const draft = await readRichText({
        inline: options.description,
        flag: "--description",
        subject: "worklog description",
        allow: new Set(options.allow),
      });
      const text = omitIfBlank(draft?.text);

      const worklog = await jira.addWorklog({
        issueKey,
        timeSpentSeconds,
        startedAt,
        comment: text === undefined ? undefined : await toLinkedAdf(text, jira),
      });

      await saveState({
        ...state,
        lastIssueKey: issueKey,
      });

      console.log(`Logged ${duration} on ${issueKey} (${worklog.id})`);
    });
}

function parseDuration(input: string): number {
  const trimmed = input.trim();
  const parts = trimmed.split(/\s+/);
  let totalSeconds = 0;

  for (const part of parts) {
    const match = /^([0-9]+)([hms])$/.exec(part);

    if (!match) {
      throw new Error("Duration must be like 30m, 2h, or 45s.");
    }

    const value = Number(match[1]);
    const unit = match[2];

    if (Number.isNaN(value) || value <= 0) {
      throw new Error("Duration must be a positive number.");
    }

    switch (unit) {
      case "h":
        totalSeconds += value * 3600;
        break;
      case "m":
        totalSeconds += value * 60;
        break;
      case "s":
        totalSeconds += value;
        break;
      default:
        throw new Error("Duration must use h, m, or s.");
    }
  }

  if (totalSeconds <= 0) {
    throw new Error("Duration must be a positive number.");
  }

  return totalSeconds;
}

function resolveStartedAt(date?: string, time?: string): string {
  const resolvedDate = date ?? new Date().toISOString().slice(0, 10);

  if (!/^\d{4}-\d{2}-\d{2}$/.test(resolvedDate)) {
    throw new Error("Date must be in YYYY-MM-DD format.");
  }

  const safeTime = time ?? "09:00";
  if (!/^\d{2}:\d{2}$/.test(safeTime)) {
    throw new Error("Time must be in HH:MM format.");
  }

  // The format checks above leave exactly three numbers, then two.
  const [year, month, day] = resolvedDate.split("-").map(Number) as [
    number,
    number,
    number,
  ];
  const [hour, minute] = safeTime.split(":").map(Number) as [number, number];
  const started = new Date(year, month - 1, day, hour, minute, 0, 0);

  return formatJiraDate(started);
}
