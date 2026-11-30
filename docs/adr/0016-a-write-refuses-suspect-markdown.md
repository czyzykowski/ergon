# A write refuses Suspect markdown

Every rich-text write (`new`, `edit --description`, `comment`,
`log --description`) refuses markdown that ergon would write faithfully but that
is almost certainly a mistake: Jira wiki markup, a pipe table with no delimiter
row, a path on the author's machine. Such markdown is called Suspect.
`ergon check` reports the same Findings without writing. This amends
[ADR 0010](./0010-markdown-is-ergons-rich-text-format.md), which said "the
guarantee is about fidelity, not intent", without superseding it. Fidelity is
unchanged: the Expressible set is the same. A second, separate refusal now sits
next to it.

ADR 0010 left intent alone because a converter can't tell a mistake from a
choice. These three kinds are different: in a Jira body they are mistakes nearly
every time, and they are wrong forever once written, seen only on readback. The
agent-usage retro showed agents skipping a separate checker, or being blocked
from running it. A refusal at write time is the one signal they reliably act on.

The waiver is `--allow <rule>`, per kind, and not `--force`. ADR 0010 keeps
`--force` for one job, replacing content ergon can't reproduce, so that a caller
reaching for it for one reason doesn't silently accept the other. A Suspect
refusal is a third reason, and the same argument keeps it off `--force`. It is
per kind, so waiving a quoted `{code}` sample doesn't also let a `/Users/` path
through. Anything not Expressible still has no override.

On a Replacement, a Suspect match already present in the current content (same
rule, same text) is noted, not refused. The content being overwritten belongs to
someone else. Refusing an unrelated edit because of their leftovers would force
the editor to clean up text they didn't write, or reach for the waiver and stop
seeing new mistakes.

Rejected: Findings only from `ergon check`, or as stderr warnings on write. Both
rely on the caller looking, which is the failure the retro recorded.

## Consequences

Two changes to the write path ride with this, because they remove two of the
checker's tiers instead of enforcing them:

- A soft wrap in a paragraph becomes a space, not a hard line break, as in
  CommonMark. A caller who used bare newlines for line breaks gets one line.
  `renderAdf` already writes hard breaks as `\` plus a newline, so existing
  bodies round-trip unchanged.
- A bare ticket key whose project exists on the site becomes a link, and such a
  link reads back as the bare key, so the round trip still holds. Which projects
  exist is cached in `~/.config/ergon/cache/project-keys.json` and refetched on
  a miss. The cache is a fact about the site, not a remembered human choice, so
  ADR 0001 doesn't reach it: Non-interactive runs use it too. A miss always
  refetches, so two people running the same command get the same links.
