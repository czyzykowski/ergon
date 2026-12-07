import type { Command } from "cliffy/command/mod.ts";
import { JiraClient } from "../../api/jira.ts";
import { loadConfig } from "../../config.ts";
import { isInteractive } from "../../interactive.ts";
import { runningSince } from "../../intervals.ts";
import { listIntervals, openInterval } from "../../ledger.ts";
import { loadState, saveState } from "../../state.ts";

export function registerStartCommand(program: Command): void {
  program
    .command("start [issueKey:string]")
    .description("Open an Interval on an issue.")
    .action(async (_options, issueKey?: string) => {
      const config = await loadConfig();
      const state = await loadState();
      const key = issueKey ??
        (isInteractive() ? state.lastIssueKey : undefined);

      if (!key) {
        throw new Error("An issue key is required; pass it to start.");
      }

      const jira = new JiraClient(config.jira, config.defaults?.projects);
      const issue = await jira.getIssue(key);
      const now = new Date();
      const opening = await openInterval(issue.key, now);

      if (opening.kind === "alreadyOpen") {
        console.log(
          `${issue.key} already running since ${
            runningSince(opening.interval, now)
          }`,
        );
        return;
      }

      console.log(`Started ${issue.key}: ${issue.summary}`);

      const { intervals } = await listIntervals();
      for (const other of intervals) {
        if (other.issueKey === issue.key) continue;
        console.log(
          `Also running: ${other.issueKey} since ${runningSince(other, now)}`,
        );
      }

      await saveState({
        ...state,
        lastIssueKey: issue.key,
        lastProject: issue.projectKey || state.lastProject,
      });
    });
}
