import type { Command } from "cliffy/command/mod.ts";
import { renderAdf } from "../../adf.ts";
import { JiraClient } from "../../api/jira.ts";
import type { SuspectRule } from "../../check.ts";
import { loadConfig } from "../../config.ts";
import { editInBuffer } from "../../editor.ts";
import { assigneeField } from "../../flags.ts";
import { isInteractive } from "../../interactive.ts";
import { assertRewritable } from "../../rewrite.ts";
import {
  requireSprintFieldId,
  resolveSprintId,
  type SprintTarget,
} from "../../sprint.ts";
import { readProjectKeys, toLinkedAdf } from "../../project_keys.ts";
import { loadState } from "../../state.ts";
import {
  assertReplaceable,
  type Draft,
  readRichText,
} from "../../text_source.ts";
import type { ProjectFieldDefaults } from "../../types.ts";
import { ALLOW_HELP, SUSPECT_RULE_TYPE } from "../check/mod.ts";
import type { EditOptions } from "./fields.ts";
import { fieldFlagList, planEdit } from "./fields.ts";

export function registerEditCommand(program: Command): void {
  program
    .command("edit [issueKey:string]")
    .description("Edit a Jira issue's fields.")
    .option("--summary <summary:string>", "New summary")
    .option(
      "--description <description:string>",
      "New description, or '-' to read it from stdin",
    )
    .option(
      "--due <due:string>",
      "Due date in YYYY-MM-DD format, or 'none' to clear it",
    )
    .option(
      "--sprint <sprint:string>",
      "Sprint id, or an active sprint's name ('ergon sprints <project>' lists them); 'active' for the active sprint, 'none' to clear it",
    )
    .option(
      "--assignee <assignee:string>",
      "'me' to assign the issue to yourself, 'none' to unassign it",
    )
    .option("--force", "Overwrite a description ergon cannot round-trip")
    .type("rule", SUSPECT_RULE_TYPE)
    .option("--allow <rule:rule>", ALLOW_HELP, { collect: true })
    .action(async (
      options: EditOptions & { allow?: SuspectRule[] },
      issueKey?: string,
    ) => {
      const config = await loadConfig();
      const state = await loadState();
      const key = issueKey ?? state.lastIssueKey;
      const allow = new Set(options.allow);

      if (!key) {
        throw new Error("Provide an issue key or run from a previous issue.");
      }

      const plan = planEdit(options);

      if (plan.opensEditor && !isInteractive()) {
        throw new Error(
          `A field to edit is required; pass ${fieldFlagList()}.`,
        );
      }

      // Read before the first Jira call, so an empty pipe or markdown ergon
      // cannot write is refused before anything is fetched. `edit` never
      // prompts once a field flag is given, so stdin is not contended here.
      const description = await readRichText({
        inline: options.description,
        flag: "--description",
        subject: "Description",
        allow,
        replacement: true,
      });

      const jira = new JiraClient(
        config.jira,
        config.defaults?.projects,
        await readProjectKeys(),
      );

      // Only what this invocation actually needs: a write that does not touch
      // the Description does not consult it.
      const wanted: string[] = [];
      if (plan.fetchesDescription) wanted.push("description");
      if (plan.writes.some((write) => write.field === "sprint")) {
        wanted.push("project");
      }

      const current = wanted.length > 0
        ? await jira.getIssueFields(key, wanted)
        : {};

      if (plan.fetchesDescription) {
        assertRewritable({
          subject: `${key}'s description`,
          doc: current.description,
          supplied: options.description !== undefined,
          force: options.force === true,
          flag: "--description",
          links: jira.links,
        });
      }

      const fields: Record<string, unknown> = {};
      const changed: string[] = [];
      const currentDescription = renderAdf(current.description, jira.links)
        .text;

      if (plan.opensEditor) {
        const edited = await editInBuffer({
          subject: key,
          current: currentDescription,
          missingEditor:
            "Set $EDITOR (or $VISUAL) to edit a description, or pass --description.",
        });

        if (edited !== undefined) {
          assertReplaceable(edited, allow, currentDescription);
          fields.description = await toAdfField(edited.text, jira);
          changed.push("description");
        }
      }

      for (const write of plan.writes) {
        switch (write.field) {
          case "description": {
            // planEdit writes the Description only when --description was
            // given, and readRichText returns text whenever it was.
            const draft = description as Draft;
            assertReplaceable(draft, allow, currentDescription);
            fields.description = await toAdfField(draft.text, jira);
            changed.push("description");
            break;
          }
          case "summary":
            fields.summary = write.value;
            changed.push("summary");
            break;
          case "due":
            fields.duedate = write.value;
            changed.push("due");
            break;
          case "sprint": {
            // `edit` names an issue rather than a project, so the project — and
            // with it the field to write — comes from the issue itself.
            const projectKey = projectKeyOf(current.project, key);
            const fieldDefaults = config.defaults?.projects?.[projectKey]
              ?.fields;

            fields[
              requireSprintFieldId(fieldDefaults?.sprintFieldId, projectKey)
            ] = await resolveSprint(
              jira,
              fieldDefaults,
              projectKey,
              write.target,
            );
            changed.push("sprint");
            break;
          }
          case "assignee":
            fields.assignee = await assigneeField(
              write.target,
              () => jira.getMyAccountId(),
            );
            changed.push("assignee");
            break;
        }
      }

      if (changed.length === 0) {
        console.log(`No changes for ${key}`);
        return;
      }

      await jira.updateIssue(key, fields);
      console.log(`Updated ${key} (${changed.join(", ")})`);
    });
}

/**
 * Jira clears a rich-text field with null rather than an empty document, so an
 * empty description has to be sent as null. Only inline `--description ""` or
 * an emptied editor buffer gets here empty: a pipe holding nothing is refused
 * when it is read, because naming a Source asserts there is text.
 */
async function toAdfField(text: string, jira: JiraClient): Promise<unknown> {
  return text.length === 0 ? null : await toLinkedAdf(text, jira);
}

function projectKeyOf(project: unknown, issueKey: string): string {
  const key = (project as { key?: string } | undefined)?.key;

  if (!key) {
    throw new Error(`Could not read the project ${issueKey} belongs to.`);
  }

  return key;
}

/** The sprint id to write, or null to take the issue out of its Sprint. */
async function resolveSprint(
  jira: JiraClient,
  fieldDefaults: ProjectFieldDefaults | undefined,
  projectKey: string,
  target: SprintTarget,
): Promise<number | null> {
  if (target.kind === "none") return null;
  if (target.kind === "id") return target.id;

  return await resolveSprintId({
    projectKey,
    jira,
    boards: await jira.listBoards(projectKey),
    configuredBoardId: fieldDefaults?.sprintBoardId,
    name: target.kind === "name" ? target.name : undefined,
  });
}
