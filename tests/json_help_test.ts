import { assert, assertEquals, assertFalse } from "testing/asserts.ts";
import type { Command } from "cliffy/command/mod.ts";
import { buildCommand } from "../src/main.ts";

const SECTION = "\n  JSON fields (--json)";

function commandsWithJson(command: Command): Command[] {
  return command.getCommands().flatMap((sub) => [
    ...(sub.hasOption("json") ? [sub] : []),
    ...commandsWithJson(sub),
  ]);
}

function lookUp(name: string): Command {
  const command = buildCommand().getCommand(name);
  assert(command, `no ${name} command`);
  return command;
}

Deno.test("every command with --json ends its help with its JSON fields, uncoloured", () => {
  const commands = commandsWithJson(buildCommand());
  assert(commands.some((command) => command.getName() === "get"));

  for (const command of commands) {
    const help = command.getHelp();
    const [, section] = help.split(SECTION);

    assert(section, `${command.getName()} --help lists no JSON fields`);
    assertFalse(
      help.includes("\x1b["),
      `${command.getName()} help is coloured`,
    );
    assert(
      section.split("\n").slice(1, -1).every((line) => line.startsWith("    ")),
      `${command.getName()} --help leaves a JSON field unindented`,
    );
  }
});

Deno.test("labels --help ends with one line saying its JSON is bare strings", () => {
  assert(
    lookUp("labels").getHelp().endsWith(
      "\n\n  JSON fields (--json), an array of strings: each a label's name, after --filter.\n",
    ),
  );
});

Deno.test("get --help documents parentKey as null when there is no Parent", () => {
  const help = lookUp("get").getHelp();

  assertEquals(
    help.split("\n").find((line) => line.trimStart().startsWith("parentKey")),
    "    parentKey                string|null  The Parent's key, Epic or not; null when it has no Parent.",
  );
});

Deno.test("a command without --json shows no JSON fields", () => {
  assertFalse(lookUp("open").getHelp().includes(SECTION));
});
