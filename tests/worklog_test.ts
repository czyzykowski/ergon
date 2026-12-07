import { assertEquals, assertMatch } from "testing/asserts.ts";
import { stub } from "testing/mock.ts";
import {
  formatJiraDate,
  JiraClient,
  worklogBody,
  worklogPath,
} from "../src/api/jira.ts";

Deno.test("worklogBody sends the comment as an ADF document", () => {
  assertEquals(
    worklogBody({
      issueKey: "PGR-642",
      timeSpentSeconds: 1800,
      startedAt: "2026-09-16T15:00:00.000+0200",
      comment: "Pickaxe Daily Standup",
    }),
    {
      timeSpentSeconds: 1800,
      started: "2026-09-16T15:00:00.000+0200",
      comment: {
        type: "doc",
        version: 1,
        content: [{
          type: "paragraph",
          content: [{ type: "text", text: "Pickaxe Daily Standup" }],
        }],
      },
    },
  );
});

Deno.test("worklogBody leaves out what was not given", () => {
  assertEquals(worklogBody({ issueKey: "PGR-642", timeSpentSeconds: 900 }), {
    timeSpentSeconds: 900,
  });
});

Deno.test("logging asks Jira not to notify, and leaves the estimate to Jira", () => {
  assertEquals(
    worklogPath("PGR-642"),
    "/rest/api/3/issue/PGR-642/worklog?notifyUsers=false",
  );
});

Deno.test("a removal is just as quiet, and leaves the estimate alone", () => {
  assertEquals(
    worklogPath("PGR-642", "45231"),
    "/rest/api/3/issue/PGR-642/worklog/45231" +
      "?notifyUsers=false&adjustEstimate=leave",
  );
});

Deno.test("an issue key with a character needing escaping is encoded", () => {
  assertEquals(
    worklogPath("PGR 642", "45231"),
    "/rest/api/3/issue/PGR%20642/worklog/45231" +
      "?notifyUsers=false&adjustEstimate=leave",
  );
});

Deno.test("a Jira date is the local wall clock with its offset, to the millisecond", () => {
  const instant = new Date(2026, 0, 5, 7, 8, 9, 5);

  const formatted = formatJiraDate(instant);

  assertMatch(
    formatted,
    /^2026-01-05T07:08:09\.005[+-]\d{4}$/,
  );
  assertEquals(Date.parse(formatted), instant.getTime());
});

Deno.test("an issue's Worklogs can be read within a window of start times", async () => {
  const requested: string[] = [];
  using _fetch = stub(globalThis, "fetch", (input: string | URL | Request) => {
    requested.push(input instanceof Request ? input.url : String(input));
    return Promise.resolve(Response.json({ worklogs: [] }));
  });
  const jira = new JiraClient({
    baseUrl: "https://jira.invalid",
    email: "e",
    apiToken: "t",
  });

  await jira.listIssueWorklogs("PCK-1", {
    startedAfter: 1765094340000,
    startedBefore: 1765094460000,
  });
  await jira.listIssueWorklogs("PCK-1");

  assertEquals(requested, [
    "https://jira.invalid/rest/api/3/issue/PCK-1/worklog?startedAfter=1765094340000&startedBefore=1765094460000",
    "https://jira.invalid/rest/api/3/issue/PCK-1/worklog",
  ]);
});
