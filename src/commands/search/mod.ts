import type { Command } from "cliffy/command/mod.ts";
import { ISSUE_JSON_FIELDS, JiraClient } from "../../api/jira.ts";
import { readProjectKeys } from "../../project_keys.ts";
import { loadConfig, requireDeclaredProject } from "../../config.ts";
import { withJsonFields } from "../../json_help.ts";

interface SearchOptions {
  project?: string;
  status?: string;
  json?: boolean;
  limit: number;
}

export function registerSearchCommand(program: Command): void {
  program
    .command("search <query:string>")
    .description("Search Jira issues by text.")
    .option("--project <project:string>", "Filter by project key")
    .option("--status <status:string>", "Comma-separated statuses")
    .option("--json", "Output raw JSON")
    .option("--limit <limit:number>", "Max results", { default: 20 })
    .help(withJsonFields({ kind: "list", fields: ISSUE_JSON_FIELDS }))
    .action(async (options: SearchOptions, query: string) => {
      const config = await loadConfig();

      // Jira answers a project key it does not know with no issues rather
      // than an error, so a typo would read as "nothing matched".
      if (options.project) {
        requireDeclaredProject(config.defaults?.projects, options.project);
      }

      const jira = new JiraClient(
        config.jira,
        config.defaults?.projects,
        await readProjectKeys(),
      );
      const jql = buildJql(query, options.project, options.status);
      const issues = await jira.search(jql, options.limit);

      if (options.json) {
        console.log(JSON.stringify(issues, null, 2));
        return;
      }

      if (issues.length === 0) {
        console.log("No issues found.");
        return;
      }

      for (const issue of issues) {
        console.log(`${issue.key} [${issue.status}] ${issue.summary}`);
      }
    });
}

function buildJql(query: string, project?: string, status?: string): string {
  const clauses = [
    `text ~ "${query.replace(/"/g, '\\"')}"`,
  ];

  if (project) {
    clauses.push(`project = ${project}`);
  }

  if (status) {
    const statuses = status
      .split(",")
      .map((value) => value.trim())
      .filter((value) => value.length > 0);

    if (statuses.length > 0) {
      const list = statuses.map((value) => `"${value}"`).join(", ");
      clauses.push(`status in (${list})`);
    }
  }

  return `${clauses.join(" AND ")} ORDER BY updated DESC`;
}
