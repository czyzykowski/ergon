# Jira's answers in tests are recorded, not written

Tests that reach Jira run against a replay server in this repo: a `Deno.serve`
on 127.0.0.1, which ergon reaches through its configured base URL. It answers
from a golden set of scenarios, each one an ergon command, the Jira exchanges it
causes and the output it prints. The exchanges are recorded from a free Jira
Cloud site kept only for this, with ids, keys, timestamps and `self` URLs
normalised to placeholders. Replay is strict: a request the scenario did not
record fails the test with a diff. Failure tests take a recorded scenario and
add a fault on top — a stall past the timeout, a dropped connection, a truncated
body, a 429 or a 5xx — so there is one fake, and it is fed only by recordings.

Hand-written stubs answer the way their author believes Jira does. The
`assignee_test` stub returned `fields` from `POST /issue`, which Jira never
does, and hid a bug in `ergon new` until it was run live (see NOTES.md). A
recording is something Jira actually said, and re-recording turns any drift in
Jira into a diff in review. A hand edit to a recording is allowed only for a
case the free site cannot produce, and the scenario says why.

The live suite runs on demand and before a release is tagged, never in
`deno task test`. The free site's URL is committed in the suite and only its
token comes from the environment, and the suite runs under a temporary `HOME`,
so it cannot read ergon's real config or write to a working Jira.

Rejected:

- WireMock, the only existing tool with both recording and real socket faults.
  It brings a JVM or Docker into every test run.
- MSW. It works under Deno but has no recorder, and its faults are synthesised
  inside the process, so they never exercise `fetch`'s timeout.
- nock, which does not intercept `fetch` under Deno 2; Polly.js, without a
  release since 2023; and Pact, which needs the provider to verify contracts,
  and Atlassian will not.
- Atlassian's OpenAPI spec as the source of truth. It has duplicate paths and
  responses that disagree with it, so it can only ever warn.
