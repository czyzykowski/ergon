# Agent Instructions (ergon)

`ergon` is a Deno CLI for Jira and Clockwork work, with local state.

## Where things are recorded

- What a user needs to know goes in `README.md`.
- Facts, discoveries and next steps go in `NOTES.md`, whose Progress list tracks
  milestones; decisions go in an ADR under `docs/adr/`.

## Changing ergon

- Before changing a behaviour, read the ADR in `docs/adr/` that decided it.
- Name code, docs and messages with the terms `GLOSSARY.md` defines.
- Keep changes small and focused, and commit after each atomic change.
- Build with Deno alone; a new external binary is the user's call.
- After any substantial change, rebuild the `ergon` on `PATH`:
  `deno compile --allow-net --allow-read --allow-env --allow-write --allow-run -o ~/.local/bin/ergon src/main.ts`.
- When a command, flag or `--json` field is added, changed or removed, say so in
  your summary and suggest updating the `jira` and `worktime` Claude skills.
  They carry their own ergon command references, and agents follow them without
  checking the CLI, so this change is the only moment anyone notices the drift.

## Code without comments

TypeScript carries everything in code: names, extracted functions and test names
say what a comment would. The only comments are bare tool directives, such as
`// deno-lint-ignore <rule>` or `// @ts-expect-error`.
[ADR 0017](docs/adr/0017-code-carries-no-comments.md) maps each kind of comment
to its home. `deno task check:comments` enforces this on added and changed
lines: a comment on a line you change goes, comments elsewhere stay. Nix, YAML
and shell keep their comments.

## Checks

- `deno task check` runs everything CI does. The pre-commit hook runs only the
  static checks, so run `deno task test` yourself before committing a behaviour
  change. Plain `deno test` lacks the permissions the tests need.

### Mutation testing

The pre-push hook mutates the lines your branch changed and blocks the push on
each _survivor_, printed as `file:line:col Status Mutator: original → mutant`. A
survivor is a change to your code that no test notices. For each one:

1. Write or tighten a test that passes on the original and fails on the mutant,
   then rerun `deno task mutate:diff` until it reports no survivors.
2. When no test can tell the two apart, the mutated code is redundant: a
   shortcut the general path covers, or a check that cannot fail. Simplify it
   away so the mutant has nothing to change. If no simpler shape exists, stop
   and show the user the survivor.

A `Timeout` usually means a busy machine: rerun before treating it as a
survivor. When the hook stops at its three-minute limit, the branch is too big;
tell the user. Skipping the hook with `--no-verify` is the user's decision, so
ask them.
