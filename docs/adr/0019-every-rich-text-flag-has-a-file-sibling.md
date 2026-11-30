# Every rich-text flag has a file sibling

Supersedes [ADR 0012](./0012-a-file-flag-only-where-stdin-is-contended.md).

Each rich-text flag that takes text inline gets a `-file` sibling that takes a
path, or `-` for stdin: `new --description-file` (already there),
`edit --description-file`, `comment --body-file` and `log --description-file`. A
sibling is mutually exclusive with its inline flag, as on `new` today.

ADR 0012 gave a path flag only to `ergon new`, because there a prompt contends
for stdin. Elsewhere `--description - < spec.md` already reads a file, so a path
flag looked like a second spelling of a shell redirect that would cost a skill
line and buy nothing. It also expected the asymmetry to look like an oversight,
and said so.

The agent-usage retro showed both halves of that bet failing. Agents learn
`--description-file` on `new` and reach for it on `edit`. That failed four
times, and `comment --file` failed once. In one session a `| tail` swallowed the
error, so the fallback never ran. The redirect works, but nothing makes an agent
reach for it, and the flag it does reach for doesn't exist. The skill-surface
argument also points the other way once it is counted honestly. "Every rich-text
flag has a `-file` sibling" is one line in a skill. "Only `new` has one, use
`- <` elsewhere" is the exception a skill has to carry and an agent has to
remember, and the retro shows agents don't.

Rejected: keeping ADR 0012 and fixing the skills alone. The skills already
showed `new --description-file`, and that is where agents learned it.

## Consequences

- Rich-text flags are `--description` on `new`, `edit` and `log`, and `--body`
  on `comment`. The comment sibling is `--body-file`, not `--file`. A caller who
  learned the `<flag>-file` pattern guesses it right.
- What ADR 0012 wrote against the Source still holds: `-` on a path flag means
  stdin, and stdin is refused where the run may still prompt. That is still only
  `ergon new`. `edit`, `comment` and `log` open no prompt once a Source is
  named.
- Every check that applies to a Source applies to both flags alike: the
  Expressible check, the Suspect refusal of
  [ADR 0016](./0016-a-write-refuses-suspect-markdown.md), and the Replacement
  guard of [ADR 0010](./0010-markdown-is-ergons-rich-text-format.md) with its
  `--force`.
- A rich-text flag added later gets its sibling at the same time.
