import { assertEquals } from "testing/asserts.ts";
import {
  ATTACHMENT_JSON_FIELDS,
  COMMENT_JSON_FIELDS,
  ISSUE_JSON_FIELDS,
  type JiraCommentResponse,
  mapAttachment,
  mapComment,
  mapIssue,
} from "../src/api/jira.ts";
import { selectAttachments } from "../src/commands/attachments/mod.ts";
import {
  CLIENT_SOW_JSON_FIELDS,
  clientSowOptions,
} from "../src/commands/client_sows/mod.ts";
import {
  STATUS_JSON_FIELDS,
  statusOutput,
} from "../src/commands/status/mod.ts";
import type { JsonField } from "../src/json_fields.ts";
import { listOpenSprints, OPEN_SPRINT_JSON_FIELDS } from "../src/sprint.ts";
import type { ProjectDefaults } from "../src/types.ts";
import { assembleDay, WORKLOG_JSON_FIELDS } from "../src/worklogs.ts";
import { assertConforms } from "./json_conformance.ts";
import { recordedIssue, recordedSearch } from "./recorded.ts";
import { loadScenario } from "./replay/scenario.ts";
import { replay } from "./replay/server.ts";

const DECLARED: Record<string, ProjectDefaults> = {
  SCRUM: {
    fields: {
      sprintFieldId: "customfield_10020",
      clientSowFieldId: "customfield_10021",
    },
  },
};

function record(fields: readonly JsonField[]) {
  return { kind: "record", fields } as const;
}

function list(fields: readonly JsonField[]) {
  return { kind: "list", fields } as const;
}

function asJson(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value));
}

async function replayedJson(scenario: string): Promise<unknown> {
  const recorded = await loadScenario(scenario);
  const run = await replay({
    ...recorded,
    command: [...recorded.command, "--json"],
  });
  assertEquals(run.code, 0, run.stderr);
  return JSON.parse(run.stdout);
}

Deno.test("get --json conforms to the issue fields, with and without a Parent", async () => {
  for (const scenario of ["get-issue", "get-issue-with-parent"]) {
    assertConforms(
      await replayedJson(scenario),
      record(ISSUE_JSON_FIELDS),
    );
  }
});

Deno.test("ls --json conforms to the issue fields", async () => {
  assertConforms(await replayedJson("ls-project"), list(ISSUE_JSON_FIELDS));
});

Deno.test("comment --json conforms to the Comment fields", async () => {
  assertConforms(
    await replayedJson("comment-links-a-key"),
    record(COMMENT_JSON_FIELDS),
  );
});

Deno.test("a mapped issue conforms whether or not its project declares field ids", async () => {
  const fetched = [
    await recordedIssue("get-issue"),
    await recordedIssue("get-issue-with-parent"),
  ];
  const searched = await recordedSearch("ls-project");

  for (const projects of [DECLARED, {}]) {
    for (const issue of [...fetched, ...searched]) {
      assertConforms(
        asJson(mapIssue(issue, projects)),
        record(ISSUE_JSON_FIELDS),
      );
    }
  }
});

const RESTRICTED: JiraCommentResponse = {
  id: "10236",
  author: { displayName: "Ada Lovelace" },
  body: {
    type: "doc",
    version: 1,
    content: [{
      type: "paragraph",
      content: [{ type: "text", text: "Credentials rotated." }],
    }],
  },
  created: "2026-08-16T08:00:00.000+0100",
  updated: "2026-08-16T08:00:00.000+0100",
  visibility: { type: "role", value: "Developers" },
};

Deno.test("a Comment conforms restricted or not, and with its author hidden", () => {
  const { author: _hidden, ...unauthored } = RESTRICTED;
  const { visibility: _open, ...unrestricted } = RESTRICTED;

  assertConforms(
    asJson([RESTRICTED, unauthored, unrestricted].map((c) => mapComment(c))),
    list(COMMENT_JSON_FIELDS),
  );
});

Deno.test("a day's Worklogs conform, with and without a comment", () => {
  const day = assembleDay(
    [{
      issueKey: "PCK-12",
      worklogs: [
        {
          id: "45231",
          author: { accountId: "557058:me" },
          started: "2026-09-17T11:02:00.000+0100",
          timeSpentSeconds: 2700,
          comment: {
            type: "doc",
            version: 1,
            content: [{
              type: "paragraph",
              content: [{ type: "text", text: "Reviewed the fix" }],
            }],
          },
        },
        {
          id: "45188",
          author: { accountId: "557058:me" },
          started: "2026-09-17T09:14:00.000+0100",
          timeSpentSeconds: 3600,
        },
      ],
    }],
    "557058:me",
    "2026-09-17",
  );

  assertConforms(asJson(day), list(WORKLOG_JSON_FIELDS));
});

Deno.test("Attachments conform, listed or downloaded, author shown or hidden", () => {
  const attachments = [
    {
      id: "10423",
      filename: "checkout-error.png",
      author: { displayName: "Jane Doe" },
      created: "2026-10-02T14:11:07.000+0200",
      size: 48213,
      mimeType: "image/png",
    },
    { id: "10424", filename: "trace.txt", size: 12, mimeType: "text/plain" },
  ].map(mapAttachment);

  assertConforms(asJson(attachments), list(ATTACHMENT_JSON_FIELDS));
  assertConforms(
    asJson(selectAttachments(attachments, [], "/tmp/downloads")),
    list(ATTACHMENT_JSON_FIELDS),
  );
});

Deno.test("Open Sprints conform, dated or not, on one board or two", async () => {
  const sprints = await listOpenSprints({
    jira: {
      listOpenSprints: (boardId: number) =>
        Promise.resolve(
          boardId === 12
            ? [{
              id: 1329,
              name: "Oct 12 - 16",
              state: "active",
              startDate: "2026-10-12T07:00:00.000Z",
              endDate: "2026-10-16T15:00:00.000Z",
            }, { id: 1330, name: "Oct 19 - 23", state: "future" }]
            : [{ id: 1330, name: "Oct 19 - 23", state: "future" }],
        ),
    },
    boards: [{ id: 12, name: "Delivery" }, { id: 34, name: "Estimates" }],
  });

  assertConforms(asJson(sprints), list(OPEN_SPRINT_JSON_FIELDS));
});

Deno.test("Client SOW options conform, narrowed from what Jira sends", () => {
  const sentByJira = [
    { id: "10080", value: "Peacock: Marketing", disabled: false },
    { id: "10081", value: "Peacock: Delivery", disabled: true },
  ];

  assertConforms(
    asJson(clientSowOptions(sentByJira)),
    list(CLIENT_SOW_JSON_FIELDS),
  );
});

Deno.test("status conforms, with an open Interval and with none", () => {
  const now = new Date(2026, 11, 7, 10, 26, 0);
  const started = new Date(2026, 11, 7, 9, 14, 0).toISOString();

  for (
    const intervals of [[], [{ issueKey: "PCK-1", startedAt: started }]]
  ) {
    assertConforms(
      asJson(statusOutput(intervals, new Map(), 5400, now)),
      record(STATUS_JSON_FIELDS),
    );
  }
});
