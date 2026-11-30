# A read names a real project

[ADR 0007](./0007-sprint-field-id-is-required.md) said that naming a project is
a claim, and that the claim is "this project is one ergon is configured for". So
`ls --project` and `search --project` refuse a project that config doesn't
Declare. The refusal guards against something real: Jira answers an unknown
project with no issues rather than an error, so a typo would read as "nothing
matched". But for a read, config is the wrong list to check against.
`search --project F1TV` failed on a real project for want of a `sprintFieldId`
that a search never uses.

The claim a read makes is narrower: the project exists on the site.
`ls --project` and `search --project` now check that against the project-key
cache from `specs/check-bodies.md`, refetching once on a miss, and refuse a
project the site doesn't have. A Declared project passes without the cache. An
undeclared project's issues have Absent Sprints and Client SOW, which ADR 0007
already allows for issues met in a cross-project sweep.

Writes keep ADR 0007's claim unchanged. So do `sprints` and `client-sows`, which
need the field ids that only config supplies: `new` and `edit` still need a
Declared project. The rest of ADR 0007 stands.

Rejected: dropping the check for reads altogether, which brings back the silent
empty answer to a typo; and a `--jql` escape hatch, which would skip the check.
