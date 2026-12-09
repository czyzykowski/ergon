import type { HelpHandler } from "cliffy/command/mod.ts";
import { HelpGenerator } from "cliffy/command/help/_help_generator.ts";
import { type JsonOutput, renderJsonHelp } from "./json_fields.ts";

export function withJsonFields(output: JsonOutput): HelpHandler {
  return (cmd, options) =>
    `${HelpGenerator.generate(cmd, { ...options, colors: false })}\n${
      renderJsonHelp(output).replace(/^/gm, "  ")
    }\n`;
}
