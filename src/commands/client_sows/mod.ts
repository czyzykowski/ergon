import type { Command } from "cliffy/command/mod.ts";
import { JiraClient, type JiraFieldOption } from "../../api/jira.ts";
import { loadConfig } from "../../config.ts";
import type { JsonField } from "../../json_fields.ts";
import { withJsonFields } from "../../json_help.ts";

interface ClientSowsOptions {
  json?: boolean;
}

export const CLIENT_SOW_JSON_FIELDS: readonly JsonField[] = [
  { key: "id", type: "string", meaning: "Jira's option id." },
  {
    key: "value",
    type: "string",
    meaning: "The option's display value.",
  },
];

export function registerClientSowsCommand(program: Command): void {
  program
    .command("client-sows <projectKey:string>")
    .description("List the Client SOW options a project accepts.")
    .option("--json", "Output raw JSON")
    .help(withJsonFields({ kind: "list", fields: CLIENT_SOW_JSON_FIELDS }))
    .action(async (options: ClientSowsOptions, projectKey: string) => {
      const config = await loadConfig();
      const fieldId = config.defaults?.projects?.[projectKey]?.fields
        ?.clientSowFieldId;

      // Answering from a guessed field id would be confidently wrong for
      // exactly the projects the caller knows least about — see docs/adr/0002.
      if (!fieldId) {
        throw new Error(
          `No Client SOW field configured for ${projectKey}. Set ` +
            `defaults.projects.${projectKey}.fields.clientSowFieldId in ` +
            `~/.config/ergon/config.yaml.`,
        );
      }

      const jira = new JiraClient(config.jira, config.defaults?.projects);
      // Deliberately uncached: the point of the command is what Jira accepts
      // now, and the metadata cache has no expiry.
      const sorted = clientSowOptions(await jira.getFieldOptions(fieldId));

      if (options.json) {
        console.log(JSON.stringify(sorted, null, 2));
        return;
      }

      if (sorted.length === 0) {
        console.log("No Client SOW options found.");
        return;
      }

      for (const sow of sorted) {
        console.log(sow.value);
      }
    });
}

export function clientSowOptions(
  options: readonly JiraFieldOption[],
): JiraFieldOption[] {
  return options
    .map((option) => ({ id: option.id, value: option.value }))
    .sort((a, b) => a.value.localeCompare(b.value));
}
