import { assertEquals, assertThrows } from "testing/asserts.ts";
import {
  type Exchange,
  type LiveRecording,
  normalise,
  replayValue,
  substitute,
} from "./replay/scenario.ts";

const SITE = "https://example.atlassian.net";

function user(accountId: string, displayName: string, emailAddress: string) {
  return {
    self: `${SITE}/rest/api/3/user?accountId=${encodeURIComponent(accountId)}`,
    accountId,
    emailAddress,
    avatarUrls: {
      "48x48": `https://secure.gravatar.com/avatar/${displayName}`,
    },
    displayName,
  };
}

function answered(path: string, body: Record<string, unknown>): Exchange {
  return {
    request: { method: "GET", path, query: {} },
    response: {
      status: 200,
      headers: { "content-type": "application/json" },
      body,
    },
  };
}

function live(command: string[], exchanges: Exchange[]): LiveRecording {
  return { siteUrl: SITE, projectKeys: ["SCRUM"], command, exchanges };
}

const ADA = user("712020:aaaa-1111", "Ada", "ada@example.org");
const BOB = user("712020:bbbb-2222", "Bob", "bob@example.org");

Deno.test("normalising gives a value one placeholder wherever it appears, and another value another", () => {
  const normalised = normalise(live(["get", "SCRUM-7"], [
    answered("/rest/api/3/issue/SCRUM-7", {
      id: "10042",
      self: `${SITE}/rest/api/3/issue/10042`,
      key: "SCRUM-7",
      fields: {
        parent: { id: "10040", key: "SCRUM-5" },
        reporter: ADA,
        assignee: BOB,
        creator: ADA,
      },
    }),
  ]));

  const ada = {
    self: "{{baseUrl}}/rest/api/3/user?accountId={{account:1}}",
    accountId: "{{account:1}}",
    emailAddress: "{{email:1}}",
    avatarUrls: { "48x48": "{{avatar:1}}" },
    displayName: "{{name:1}}",
  };
  assertEquals(normalised, {
    command: ["get", "SCRUM-{{issue:2}}"],
    exchanges: [
      answered("/rest/api/3/issue/SCRUM-{{issue:2}}", {
        id: "{{id:2}}",
        self: "{{baseUrl}}/rest/api/3/issue/{{id:2}}",
        key: "SCRUM-{{issue:2}}",
        fields: {
          parent: { id: "{{id:1}}", key: "SCRUM-{{issue:1}}" },
          reporter: ada,
          assignee: {
            self: "{{baseUrl}}/rest/api/3/user?accountId={{account:2}}",
            accountId: "{{account:2}}",
            emailAddress: "{{email:2}}",
            avatarUrls: { "48x48": "{{avatar:2}}" },
            displayName: "{{name:2}}",
          },
          creator: ada,
        },
      }),
    ],
  });
});

Deno.test("normalising numbers times in chronological order, the same instant once", () => {
  const normalised = normalise(live(["get", "SCRUM-1"], [
    answered("/rest/api/3/issue/SCRUM-1", {
      updated: "2026-11-30T18:00:00.000+0100",
      created: "2026-11-30T09:00:00.000+0000",
      statuscategorychangedate: "2026-11-30T17:00:00.000+0000",
      lastViewed: "2026-11-30T12:30:00.000+0100",
    }),
  ]));

  assertEquals(normalised.exchanges[0]?.response.body, {
    updated: "{{time:3}}",
    created: "{{time:1}}",
    statuscategorychangedate: "{{time:3}}",
    lastViewed: "{{time:2}}",
  });
});

Deno.test("normalising leaves a key or id inside a longer one alone", () => {
  const normalised = normalise(live(["get", "SCRUM-1"], [
    answered("/rest/api/3/issue/SCRUM-1", {
      id: "10000",
      key: "SCRUM-1",
      fields: {
        customfield_10000: "SCRUM-10 and 100001",
        subtasks: [{ id: "10010", key: "SCRUM-10" }],
      },
    }),
  ]));

  assertEquals(normalised.exchanges[0]?.response.body, {
    id: "{{id:1}}",
    key: "SCRUM-{{issue:1}}",
    fields: {
      customfield_10000: "SCRUM-{{issue:2}} and 100001",
      subtasks: [{ id: "{{id:2}}", key: "SCRUM-{{issue:2}}" }],
    },
  });
});

Deno.test("normalising tells apart two values where one begins the other", () => {
  const lovelace = user("712020:cccc-3333", "Ada Lovelace", "al@example.org");
  const normalised = normalise(live(["get", "SCRUM-1"], [
    answered("/rest/api/3/issue/SCRUM-1", {
      fields: { reporter: ADA, assignee: lovelace },
      renderedFields: { description: "Ada Lovelace, not Ada" },
    }),
  ]));

  assertEquals(
    normalised.exchanges[0]?.response.body,
    {
      fields: {
        reporter: {
          self: "{{baseUrl}}/rest/api/3/user?accountId={{account:1}}",
          accountId: "{{account:1}}",
          emailAddress: "{{email:1}}",
          avatarUrls: { "48x48": "{{avatar:1}}" },
          displayName: "{{name:1}}",
        },
        assignee: {
          self: "{{baseUrl}}/rest/api/3/user?accountId={{account:2}}",
          accountId: "{{account:2}}",
          emailAddress: "{{email:2}}",
          avatarUrls: { "48x48": "{{avatar:2}}" },
          displayName: "{{name:2}}",
        },
      },
      renderedFields: { description: "{{name:2}}, not {{name:1}}" },
    },
  );
});

Deno.test("normalising leaves no account id, name, email, avatar or site behind", () => {
  const normalised = normalise(live(["get", "SCRUM-1"], [
    answered("/rest/api/3/issue/SCRUM-1", {
      fields: { reporter: ADA },
      renderedFields: {
        description: `Ada (${ADA.emailAddress}) asked ${SITE}/browse/SCRUM-1`,
      },
    }),
  ]));

  const text = JSON.stringify(normalised);
  for (
    const leak of [
      ADA.accountId,
      encodeURIComponent(ADA.accountId),
      ADA.emailAddress,
      ADA.displayName,
      ADA.avatarUrls["48x48"],
      new URL(SITE).host,
    ]
  ) {
    assertEquals(text.includes(leak), false, leak);
  }
});

Deno.test("a replayed recording normalises back to the same placeholders", () => {
  const recording = live(["get", "SCRUM-12"], [
    answered("/rest/api/3/issue/SCRUM-12", {
      id: "10230",
      self: `${SITE}/rest/api/3/issue/10230`,
      key: "SCRUM-12",
      fields: {
        created: "2026-11-30T09:00:00.000+0100",
        updated: "2026-11-30T09:05:00.000+0100",
        parent: { id: "10229", key: "SCRUM-3" },
        reporter: ADA,
        assignee: BOB,
      },
    }),
  ]);
  const normalised = normalise(recording);
  const replayUrl = "http://127.0.0.1:4321";

  const replayed = substitute(normalised, replayUrl);

  assertEquals(
    normalise({ ...recording, ...replayed, siteUrl: replayUrl }),
    normalised,
  );
});

Deno.test("a placeholder replays as a value of its kind", () => {
  const url = "http://127.0.0.1:4321";

  assertEquals(
    substitute(
      [
        "{{baseUrl}}/rest/api/3/issue/{{id:3}}",
        "SCRUM-{{issue:12}}",
        "{{time:1}}",
        "{{time:2}}",
      ],
      url,
    ),
    [
      `${url}/rest/api/3/issue/10003`,
      "SCRUM-12",
      "2026-01-01T00:01:00.000+0000",
      "2026-01-01T00:02:00.000+0000",
    ],
  );
  assertThrows(() => replayValue("{{colour:1}}", url), Error, "colour");
});
