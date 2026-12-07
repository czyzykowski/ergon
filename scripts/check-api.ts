import { loadConfig } from "../src/config.ts";
import { JiraClient } from "../src/api/jira.ts";

const issueKey = Deno.args[0];

if (!issueKey) {
  console.error(
    "Usage: deno run --allow-net --allow-read --allow-env scripts/check-api.ts <ISSUE_KEY>",
  );
  Deno.exit(1);
}

const config = await loadConfig();
const jira = new JiraClient(config.jira);

const issue = await jira.getIssue(issueKey);
console.log("Jira OK:", issue.key, issue.summary);
