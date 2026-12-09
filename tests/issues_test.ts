import { assert, assertEquals, assertFalse } from "testing/asserts.ts";
import { toAdf } from "../src/adf.ts";
import { mapIssue, searchFields } from "../src/api/jira.ts";
import type { JiraIssueResponse } from "../src/api/jira.ts";
import type { JiraIssue, ProjectDefaults } from "../src/types.ts";
import { recordedIssue, recordedSearch } from "./recorded.ts";

const SPRINT_FIELD = "customfield_10010";
const SOW_FIELD = "customfield_10200";

const PROJECTS: Record<string, ProjectDefaults> = {
  PCK: { fields: { sprintFieldId: SPRINT_FIELD, clientSowFieldId: SOW_FIELD } },
};

/** As Jira answers a search: no `issuelinks`, custom fields by id. */
function searched(
  fields: Record<string, unknown> = {},
): JiraIssueResponse {
  return {
    id: "10001",
    key: "PCK-12",
    fields: {
      summary: "Fix the redirect",
      status: { name: "In Progress", statusCategory: { key: "indeterminate" } },
      issuetype: { name: "Task" },
      project: { key: "PCK" },
      created: "2026-09-01T09:00:00.000+0100",
      updated: "2026-09-17T11:30:00.000+0100",
      ...fields,
    },
  } as JiraIssueResponse;
}

const CARRIED_OVER = [
  { id: 1293, name: "Aug 24 - 28", state: "closed", boardId: 26 },
  { id: 1296, name: "Sep 14 - 19", state: "active", boardId: 26 },
  { id: 1295, name: "Sep 7 - 11", state: "closed", boardId: 26 },
];

Deno.test("an issue carries its priority, due date, sprints and Client SOW", () => {
  const issue = mapIssue(
    searched({
      priority: { name: "Medium", id: "3" },
      duedate: "2026-09-24",
      [SPRINT_FIELD]: [{ id: 1296, name: "Sep 14 - 19", state: "active" }],
      [SOW_FIELD]: { id: "10080", value: "Peacock: Marketing" },
    }),
    PROJECTS,
  );

  assertEquals(issue.priority, "Medium");
  assertEquals(issue.dueDate, "2026-09-24");
  assertEquals(issue.sprints, [{ name: "Sep 14 - 19", state: "active" }]);
  assertEquals(issue.clientSow, "Peacock: Marketing");
});

Deno.test("a fetched field Jira had nothing for is null, not absent", () => {
  const issue = mapIssue(
    searched({ priority: null, duedate: null, [SOW_FIELD]: null }),
    PROJECTS,
  );

  assertEquals(issue.priority, null);
  assertEquals(issue.dueDate, null);
  assertEquals(issue.clientSow, null);
  assert("clientSow" in issue);
});

Deno.test("sprints keep Jira's order, which is the board's and not chronology", () => {
  const issue = mapIssue(
    searched({ [SPRINT_FIELD]: CARRIED_OVER }),
    PROJECTS,
  );

  assertEquals(issue.sprints, [
    { name: "Aug 24 - 28", state: "closed" },
    { name: "Sep 14 - 19", state: "active" },
    { name: "Sep 7 - 11", state: "closed" },
  ]);
});

Deno.test("an issue planned into a future sprint is not an issue in none", () => {
  const planned = mapIssue(
    searched({
      [SPRINT_FIELD]: [{ id: 1300, name: "Sep 21 - 25", state: "future" }],
    }),
    PROJECTS,
  );
  const unplanned = mapIssue(searched({ [SPRINT_FIELD]: null }), PROJECTS);

  assertEquals(planned.sprints, [{ name: "Sep 21 - 25", state: "future" }]);
  assertEquals(unplanned.sprints, []);
});

Deno.test("a project ergon has no sprint field id for reports Absent sprints", () => {
  const issue = mapIssue(searched({ [SPRINT_FIELD]: CARRIED_OVER }), {});

  assertFalse("sprints" in issue);
  assertEquals(JSON.stringify(issue).includes("sprints"), false);
});

Deno.test("a project ergon has no Client SOW field id for reports it Absent", () => {
  const issue = mapIssue(
    searched({ [SOW_FIELD]: { value: "Peacock: Marketing" } }),
    { PCK: { fields: { sprintFieldId: SPRINT_FIELD } } },
  );

  assertFalse("clientSow" in issue);
  assert("sprints" in issue);
});

Deno.test("a searched issue has no links key, because nobody asked Jira", () => {
  const issue = mapIssue(searched(), PROJECTS);

  assertFalse("links" in issue);
});

Deno.test("a fetched issue carries its links, empty or not", () => {
  const issue = mapIssue(searched({ issuelinks: [] }), PROJECTS);

  assert("links" in issue);
  assertEquals(issue.links, []);
});

Deno.test("a fetched issue carries its Reporter's display name", () => {
  const issue = mapIssue(
    searched({
      reporter: { accountId: "5f1a", displayName: "Bobby Vazquez" },
    }),
    PROJECTS,
  );

  assertEquals(issue.reporter, "Bobby Vazquez");
});

Deno.test("an issue Jira reports no Reporter for has a null one", () => {
  const issue = mapIssue(searched({ reporter: null }), PROJECTS);

  assert("reporter" in issue);
  assertEquals(issue.reporter, null);
});

Deno.test("a Reporter Jira hides is Absent, so it never reads as nobody", () => {
  const issue = mapIssue(
    searched({ reporter: { accountId: "5f1a" } }),
    PROJECTS,
  );

  assertFalse("reporter" in issue);
});

Deno.test("a searched issue has no reporter key, because nobody asked Jira", () => {
  const issue = mapIssue(searched(), PROJECTS);

  assertFalse("reporter" in issue);
});

Deno.test("a search asks for every declared project's custom fields, once", () => {
  const fields = searchFields({
    PCK: {
      fields: { sprintFieldId: SPRINT_FIELD, clientSowFieldId: SOW_FIELD },
    },
    PGR: {
      fields: {
        sprintFieldId: SPRINT_FIELD,
        clientSowFieldId: "customfield_10300",
      },
    },
  });

  assertEquals(fields.filter((field) => field === SPRINT_FIELD).length, 1);
  assert(fields.includes(SOW_FIELD));
  assert(fields.includes("customfield_10300"));
  assert(fields.includes("priority"));
  assert(fields.includes("duedate"));
  assertFalse(fields.includes("issuelinks"));
});

Deno.test("an issue reads a key link in its Description back bare once its project is cached", () => {
  const links = { baseUrl: "https://jira.example", projects: new Set(["PCK"]) };
  const issue = mapIssue(
    {
      id: "10001",
      key: "PCK-2",
      fields: { description: toAdf("Blocked by PCK-1.", links) },
    } as JiraIssueResponse,
    PROJECTS,
    links,
  );

  assertEquals(issue.description, "Blocked by PCK-1.");
});

function asJson(issue: JiraIssue): Record<string, unknown> {
  return JSON.parse(JSON.stringify(issue));
}

Deno.test("an issue with no Parent carries a null parentKey and parentSummary in its JSON", async () => {
  const issue = asJson(mapIssue(await recordedIssue("get-issue"), {}));

  assert("parentKey" in issue);
  assert("parentSummary" in issue);
  assertEquals(issue.parentKey, null);
  assertEquals(issue.parentSummary, null);
});

Deno.test("a fetched issue under an Epic names it as its Parent", async () => {
  const issue = mapIssue(await recordedIssue("get-issue-with-parent"), {});

  assertEquals(issue.parentKey, "SCRUM-1");
  assertEquals(issue.parentSummary, "Epic 1");
});

Deno.test("a search gives each issue its Parent, or null when it has none", async () => {
  const parents = (await recordedSearch("ls-project"))
    .map((found) => mapIssue(found, {}))
    .map((
      { key, parentKey, parentSummary },
    ) => [key, parentKey, parentSummary]);

  assertEquals(parents, [
    ["SCRUM-6", "SCRUM-5", "Epic 1"],
    ["SCRUM-5", null, null],
    ["SCRUM-3", null, null],
    ["SCRUM-1", null, null],
    ["SCRUM-2", null, null],
    ["SCRUM-4", null, null],
  ]);
});
