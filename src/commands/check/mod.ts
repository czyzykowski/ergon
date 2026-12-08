import { type Command, EnumType } from "cliffy/command/mod.ts";
import {
  checkDraft,
  formatFinding,
  SUSPECT_RULES,
  type SuspectRule,
} from "../../check.ts";
import { JiraClient } from "../../api/jira.ts";
import { loadConfig } from "../../config.ts";
import { linksFor, projectKeys } from "../../project_keys.ts";
import { readDraft } from "../../text_source.ts";

export const SUSPECT_RULE_TYPE = new EnumType(SUSPECT_RULES);

export const ALLOW_HELP =
  "Waive one Suspect rule: wiki, table or local-path. Repeatable.";

interface CheckOptions {
  allow?: SuspectRule[];
}

export function registerCheckCommand(program: Command): void {
  program
    .command("check <draft:string>")
    .description(
      "Check a markdown draft as a write would, without writing it: exit 0 when clean, 1 with Findings, 2 when the check could not run.",
    )
    .type("rule", SUSPECT_RULE_TYPE)
    .option("--allow <rule:rule>", ALLOW_HELP, { collect: true })
    .error(() => {
      Deno.exitCode = 2;
    })
    .action(async (options: CheckOptions, path: string) => {
      const draft = await readDraft(path);
      const jira = new JiraClient((await loadConfig()).jira);
      await linksFor(draft.text, jira.baseUrl, projectKeys(jira));
      const findings = checkDraft({
        markdown: draft.text,
        allow: new Set(options.allow),
      });

      for (const finding of findings) {
        console.log(formatFinding(draft.label, finding));
      }

      if (findings.length > 0) Deno.exitCode = 1;
    });
}
