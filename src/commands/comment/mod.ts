import type { Command } from "cliffy/command/mod.ts";
import { renderAdf } from "../../adf.ts";
import { COMMENT_JSON_FIELDS, JiraClient } from "../../api/jira.ts";
import type { SuspectRule } from "../../check.ts";
import { loadConfig } from "../../config.ts";
import { editInBuffer } from "../../editor.ts";
import { isInteractive } from "../../interactive.ts";
import { withJsonFields } from "../../json_help.ts";
import { assertRewritable } from "../../rewrite.ts";
import { readProjectKeys, toLinkedAdf } from "../../project_keys.ts";
import { loadState } from "../../state.ts";
import {
  assertReplaceable,
  assertWritable,
  type Draft,
  readRichText,
  refuseBlank,
} from "../../text_source.ts";
import type { JiraComment } from "../../types.ts";
import { ALLOW_HELP, SUSPECT_RULE_TYPE } from "../check/mod.ts";

const BLANK_COMMENT = "A comment needs a body.";

interface CommentOptions {
  body?: string;
  id?: string;
  force?: boolean;
  json?: boolean;
  allow?: SuspectRule[];
}

export function registerCommentCommand(program: Command): void {
  program
    .command("comment [issueKey:string]")
    .description("Add a comment to a Jira issue, or edit an existing one.")
    .option(
      "--body <body:string>",
      "The comment, or '-' to read it from stdin",
    )
    .option("--id <id:string>", "Edit the comment with this id")
    .option("--force", "Overwrite a comment ergon cannot round-trip")
    .type("rule", SUSPECT_RULE_TYPE)
    .option("--allow <rule:rule>", ALLOW_HELP, { collect: true })
    .option("--json", "Output raw JSON")
    .help(withJsonFields({ kind: "record", fields: COMMENT_JSON_FIELDS }))
    .action(async (options: CommentOptions, issueKey?: string) => {
      const config = await loadConfig();
      const state = await loadState();
      const key = issueKey ?? state.lastIssueKey;
      const allow = new Set(options.allow);

      if (!key) {
        throw new Error("Provide an issue key or run from a previous issue.");
      }

      const supplied = options.body !== undefined;

      // --force means "flatten this deliberately", which is legal in exactly
      // one combination: replacing an existing Comment with a body written by
      // hand. Both other uses are mistakes rather than no-ops. See ADR 0003.
      if (options.force && options.id === undefined) {
        throw new Error("--force applies only to editing a comment with --id.");
      }

      if (options.force && !supplied) {
        throw new Error(
          "--force is not available on the editor path; pass --body to " +
            "replace the comment outright.",
        );
      }

      if (!supplied && !isInteractive()) {
        throw new Error("A comment body is required; pass --body.");
      }

      // Read before the first Jira call, so an empty pipe or markdown ergon
      // cannot write is refused before the Comment is fetched. Undefined means
      // no --body: the editor opens instead.
      const body = await readRichText({
        inline: options.body,
        flag: "--body",
        subject: "Comment",
        allow,
        replacement: options.id !== undefined,
      });

      const jira = new JiraClient(
        config.jira,
        config.defaults?.projects,
        await readProjectKeys(),
      );
      const comment = options.id === undefined
        ? await addComment(jira, key, body, allow)
        : await editComment(jira, key, options.id, {
          body,
          force: options.force === true,
          allow,
        });

      if (comment === undefined) return;

      if (options.json) {
        console.log(JSON.stringify(comment, null, 2));
        return;
      }

      console.log(
        options.id === undefined
          ? `Added comment ${comment.id} to ${key}`
          : updateReceipt(comment, key),
      );
    });
}

async function addComment(
  jira: JiraClient,
  key: string,
  supplied: Draft | undefined,
  allow: ReadonlySet<SuspectRule>,
): Promise<JiraComment | undefined> {
  const body = await resolveBody(supplied, {
    subject: `${key}-comment`,
    current: "",
    missingEditor:
      "Set $EDITOR (or $VISUAL) to write a comment, or pass --body.",
  });

  if (body === undefined) {
    console.log(`No comment added to ${key}`);
    return undefined;
  }

  assertWritable(body, allow);

  return await jira.addComment(key, await toLinkedAdf(body.text, jira));
}

/**
 * Replacing a Comment destroys whatever ergon could not reproduce in the
 * buffer, so the Comment is read first and the write refused when it holds
 * anything markdown cannot carry back — the same guard `ergon edit` gives a
 * Description, for the same reason: Jira keeps no field-level undo.
 *
 * An `--id` from another issue is left to Jira, which 404s on the mismatch.
 */
async function editComment(
  jira: JiraClient,
  key: string,
  id: string,
  supplied: {
    body: Draft | undefined;
    force: boolean;
    allow: ReadonlySet<SuspectRule>;
  },
): Promise<JiraComment | undefined> {
  const current = await jira.getComment(key, id);
  assertRewritable({
    subject: `Comment ${id} on ${key}`,
    doc: current.body,
    supplied: supplied.body !== undefined,
    force: supplied.force,
    flag: "--body",
    links: jira.links,
  });

  const currentBody = renderAdf(current.body, jira.links).text;
  const body = await resolveBody(supplied.body, {
    subject: `${key}-comment-${id}`,
    current: currentBody,
    missingEditor:
      "Set $EDITOR (or $VISUAL) to edit a comment, or pass --body.",
  });

  if (body === undefined) {
    console.log(`No changes to comment ${id} on ${key}`);
    return undefined;
  }

  assertReplaceable(body, supplied.allow, currentBody);

  return await jira.updateComment({
    issueKey: key,
    commentId: id,
    body: await toLinkedAdf(body.text, jira),
    visibility: current.visibility,
  });
}

/**
 * The Comment to write, or undefined when the operator wrote nothing.
 * `supplied` is the `--body` text already read from its Source; without it the
 * editor opens on `buffer`.
 *
 * A blank body is refused rather than treated as a clear, which is where the
 * `ergon edit --description ""` analogy deliberately stops: a Description can
 * be blank, a Comment cannot. An empty pipe never gets here — it is refused as
 * a pipe when read. An untouched editor buffer is a different thing — it
 * returns undefined above, and means "changed my mind".
 */
async function resolveBody(
  supplied: Draft | undefined,
  buffer: { subject: string; current: string; missingEditor: string },
): Promise<Draft | undefined> {
  const body = supplied ?? await editInBuffer(buffer);

  if (body !== undefined) refuseBlank(body.text, BLANK_COMMENT);

  return body;
}

/**
 * Names a restriction when the Comment carries one, so that preserving it
 * through an edit is not silent. Adding never produces one — ergon does not
 * author restrictions.
 */
function updateReceipt(comment: JiraComment, key: string): string {
  const line = `Updated comment ${comment.id} on ${key}`;

  return comment.visibility
    ? `${line} (restricted: ${comment.visibility.type} ${comment.visibility.value})`
    : line;
}
