import type { Command } from "cliffy/command/mod.ts";
import { COMMENT_JSON_FIELDS, JiraClient } from "../../api/jira.ts";
import { readProjectKeys } from "../../project_keys.ts";
import { loadConfig } from "../../config.ts";
import { withJsonFields } from "../../json_help.ts";
import { loadState } from "../../state.ts";
import { timestamp } from "../../timestamp.ts";
import type { JiraComment } from "../../types.ts";

interface CommentsOptions {
  json?: boolean;
}

export function registerCommentsCommand(program: Command): void {
  program
    .command("comments [issueKey:string]")
    .description("Read an issue's comments.")
    .option("--json", "Output raw JSON")
    .help(withJsonFields({ kind: "list", fields: COMMENT_JSON_FIELDS }))
    .action(async (options: CommentsOptions, issueKey?: string) => {
      const config = await loadConfig();
      const state = await loadState();
      const key = issueKey ?? state.lastIssueKey;

      if (!key) {
        throw new Error("Provide an issue key or run from a previous issue.");
      }

      const jira = new JiraClient(
        config.jira,
        config.defaults?.projects,
        await readProjectKeys(),
      );
      const comments = await jira.listComments(key);

      if (options.json) {
        console.log(JSON.stringify(comments, null, 2));
        return;
      }

      console.log(renderThread(comments));
    });
}

/**
 * The thread as it reads in a terminal: a header line carrying everything
 * about the Comment that is not its text, then the body indented under it.
 *
 * Bodies are printed whole. There is no command that reads one Comment, so a
 * truncated listing would leave human mode unable to read a Comment at all.
 */
export function renderThread(comments: JiraComment[]): string {
  if (comments.length === 0) return "No comments found.";

  return comments.map(renderComment).join("\n\n");
}

function renderComment(comment: JiraComment): string {
  const header = [
    `${comment.id}  ${comment.author ?? ""}  ${timestamp(comment.created)}`,
  ];

  if (comment.updated !== comment.created) {
    header.push(`(edited ${timestamp(comment.updated)})`);
  }

  if (comment.bodyDegraded.length > 0) {
    header.push(`(degraded: ${comment.bodyDegraded.join(", ")})`);
  }

  return [header.join("  "), indent(comment.body)].join("\n");
}

/** Two spaces, matching how `ergon get` indents an issue's fields. */
function indent(body: string): string {
  return body
    .split("\n")
    .map((line) => (line.length > 0 ? `  ${line}` : line))
    .join("\n");
}
