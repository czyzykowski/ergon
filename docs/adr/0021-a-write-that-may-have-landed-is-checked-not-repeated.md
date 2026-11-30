# A write that may have landed is checked, not repeated

Every Jira request has a timeout, and ergon retries a failed request only when
sending it twice cannot change the outcome. Reads and replaces are retried on
429, 502, 503, 504, a dropped connection and a timeout, up to three attempts,
waiting out `Retry-After` on a 429 and backing off otherwise. Reads are retried
whatever their method: Jira's search and changelog reads are `POST`s. Creates,
Comments, Transitions, Worklogs and Removals are never retried automatically:
they fail on the first error. A write Jira refused says so; any other failure
leaves it Unconfirmed, and the message names the command that checks whether it
landed.

A timeout after the request was sent cannot tell "Jira never got it" from "Jira
did it and the answer was lost". Retrying a `POST /worklog` in the second case
logs the same time twice, and nothing in Jira flags a duplicate. Not retrying
costs one re-run by hand; a silent retry costs a wrong day that only a wrapup
might catch.

The one write that cannot simply be re-run is posting an Interval, because the
Interval is deleted once it is posted. An Unconfirmed post leaves the Interval
in the Ledger, and the next `stop` looks in the issue's Worklogs for one with
the same start before posting: if it exists, the Interval is deleted; if not, it
is posted again. That is the identical Worklog check
[ADR 0015](./0015-a-running-interval-is-local.md) already makes before every
post, so an Unconfirmed post needs no mark of its own. The start is compared as
an instant, not as a string, since Jira may answer with a different offset than
ergon sent ([ADR 0011](./0011-a-worklog-is-removed-and-re-logged.md)).

Rejected: retrying every request, and an idempotency key. No idempotency key was
found in Jira's REST API, so a retried `POST` is always a gamble. Also rejected:
retrying by HTTP method alone, which would never retry a search.
