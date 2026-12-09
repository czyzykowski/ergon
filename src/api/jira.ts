import { type ProjectLinks, renderAdf } from "../adf.ts";
import type { BoardConfiguration } from "../board_order.ts";
import type { JsonField } from "../json_fields.ts";
import { type JiraIssueLink, renderLinks } from "../links.ts";
import type {
  AssigneeField,
  Attachment,
  IssueChild,
  IssueSprint,
  JiraComment,
  JiraConfig,
  JiraIssue,
  ProjectDefaults,
} from "../types.ts";

/**
 * The fields every search asks for. Custom field ids vary per project and are
 * added per search; `issuelinks` is deliberately not here, so that listing
 * twenty issues does not fetch twenty link graphs nobody asked for — see
 * [ADR 0006](../../docs/adr/0006-absent-means-not-fetched.md).
 */
const SEARCH_FIELDS = [
  "summary",
  "status",
  "issuetype",
  "project",
  "parent",
  "assignee",
  "description",
  "labels",
  "created",
  "updated",
  "timetracking",
  "priority",
  "duedate",
];

/**
 * The fixed field list plus every declared project's custom field ids. Jira
 * silently omits a custom field a project does not have, so asking for all of
 * them costs nothing and keeps one search able to span projects.
 */
export function searchFields(
  projects: Record<string, ProjectDefaults> = {},
): string[] {
  const custom = new Set<string>();

  for (const project of Object.values(projects)) {
    const fields = project?.fields;
    if (fields?.sprintFieldId) custom.add(fields.sprintFieldId);
    if (fields?.clientSowFieldId) custom.add(fields.clientSowFieldId);
  }

  return [...SEARCH_FIELDS, ...custom];
}

export interface JiraIssueFields {
  summary: string;
  status: { name: string; statusCategory?: { key?: string } };
  issuetype: { name: string };
  project: { key: string };
  parent?: { key: string; fields: { summary: string } };
  assignee?: { displayName?: string };
  reporter?: { displayName?: string } | null;
  description?: unknown;
  labels?: string[];
  created?: string;
  updated?: string;
  timetracking?: {
    timeSpentSeconds?: number;
    originalEstimateSeconds?: number;
  };
  priority?: { name?: string } | null;
  duedate?: string | null;
  issuelinks?: JiraIssueLink[];
}

export interface JiraIssueResponse {
  id: string;
  key: string;
  fields?: JiraIssueFields;
}

export interface JiraSearchResponse {
  issues: JiraIssueResponse[];
  nextPageToken?: string;
}

/** One dated edit from an issue's changelog, as bulkfetch returns it. */
export interface JiraChangeHistory {
  /** Epoch milliseconds: bulkfetch, unlike the rest of the API, sends a number. */
  created: number;
  items: Array<{ fieldId?: string; fromString?: string; toString?: string }>;
}

interface JiraBulkChangelogResponse {
  issueChangeLogs?: Array<{ changeHistories?: JiraChangeHistory[] }>;
  nextPageToken?: string;
}

export interface JiraIssueFieldsResponse {
  fields: Record<string, unknown>;
}

export interface JiraFieldOption {
  id: string;
  value: string;
}

export interface JiraFieldContextResponse {
  values?: Array<{ id: string }>;
}

export interface JiraFieldOptionResponse {
  values?: JiraFieldOption[];
}

export interface JiraBoard {
  id: number;
  name: string;
  /** `scrum` or `kanban`; only a scrum board holds Sprints. */
  type?: string;
}

export interface JiraBoardResponse {
  values?: JiraBoard[];
}

export interface JiraSprint {
  id: number;
  name: string;
  state?: string;
  /** ISO instants; Jira gives none to a Sprint nobody has started. */
  startDate?: string;
  endDate?: string;
}

export interface JiraSprintResponse {
  values?: JiraSprint[];
  isLast?: boolean;
}

export interface JiraBoardConfigurationResponse {
  filter?: { id?: string };
  ranking?: { rankCustomFieldId?: number };
}

export interface JiraLabelResponse {
  values?: string[];
  startAt?: number;
  maxResults?: number;
  isLast?: boolean;
  total?: number;
}

/** One element of an issue's `attachment` field, as the v3 API returns it. */
export interface JiraAttachmentResponse {
  id: string;
  filename?: string;
  /** Absent when profile visibility hides the author, which Jira permits. */
  author?: { displayName?: string };
  created?: string;
  size?: number;
  mimeType?: string;
}

/** One element of Jira's comment payload, as the v3 API returns it. */
export interface JiraCommentResponse {
  id: string;
  author?: { displayName?: string };
  body?: unknown;
  created?: string;
  updated?: string;
  visibility?: { type?: string; value?: string };
}

export interface JiraCommentsResponse {
  comments?: JiraCommentResponse[];
  startAt?: number;
  maxResults?: number;
  total?: number;
}

/** One worklog as Jira's per-issue endpoint returns it. */
export interface JiraWorklogEntry {
  id: string;
  started: string;
  /** Absent when profile visibility hides the author, which Jira permits. */
  author?: { accountId?: string; displayName?: string };
  timeSpentSeconds?: number;
  comment?: unknown;
}

export interface JiraWorklogResponse {
  id: string;
  started: string;
  timeSpentSeconds: number;
}

export interface JiraTransition {
  id: string;
  name: string;
  to: { name: string };
}

export interface JiraTransitionsResponse {
  transitions: JiraTransition[];
}

export class JiraClient {
  readonly baseUrl: string;
  readonly email: string;
  readonly apiToken: string;
  /** Declared projects, for the per-project custom field ids an issue carries. */
  readonly projects: Record<string, ProjectDefaults>;
  readonly links: ProjectLinks;

  constructor(
    config: JiraConfig,
    projects: Record<string, ProjectDefaults> = {},
    projectKeys: ReadonlySet<string> = new Set(),
  ) {
    this.baseUrl = config.baseUrl.replace(/\/$/, "");
    this.email = config.email;
    this.apiToken = config.apiToken;
    this.projects = projects;
    this.links = { baseUrl: this.baseUrl, projects: projectKeys };
  }

  async listProjectKeys(): Promise<string[]> {
    const projects = await this.request<Array<{ key: string }>>(
      "/rest/api/3/project",
      { method: "GET" },
    );

    return projects.map((project) => project.key);
  }

  async createIssue(input: {
    projectKey: string;
    summary: string;
    issueType: string;
    description?: Record<string, unknown>;
    parentKey?: string;
    labels?: string[];
    /** null makes the issue unassigned; leaving it out takes Jira's default. */
    assignee?: AssigneeField;
    customFields?: Record<string, unknown>;
  }): Promise<Pick<JiraIssue, "id" | "key">> {
    const fields: Record<string, unknown> = {
      project: { key: input.projectKey },
      summary: input.summary,
      issuetype: { name: input.issueType },
    };

    if (input.description) {
      fields.description = input.description;
    }

    if (input.assignee !== undefined) {
      fields.assignee = input.assignee;
    }

    if (input.parentKey) {
      fields.parent = { key: input.parentKey };
    }

    if (input.labels && input.labels.length > 0) {
      fields.labels = input.labels;
    }

    if (input.customFields) {
      for (const [key, value] of Object.entries(input.customFields)) {
        fields[key] = value;
      }
    }

    // Jira answers a create with the new issue's id and key and no fields, so
    // that is all there is to hand back; mapping it as an issue would read
    // every field as empty.
    const response = await this.request<Pick<JiraIssue, "id" | "key">>(
      "/rest/api/3/issue",
      {
        method: "POST",
        body: JSON.stringify({ fields }),
      },
    );

    return { id: response.id, key: response.key };
  }

  async getIssue(key: string): Promise<JiraIssue> {
    const [response, histories, children] = await Promise.all([
      this.request<JiraIssueResponse>(
        `/rest/api/3/issue/${encodeURIComponent(key)}`,
        {
          method: "GET",
        },
      ),
      // A changelog that cannot be read leaves statusSince Absent rather than
      // failing the issue: falling back to `created` would read as "never
      // transitioned", which is a different and possibly false answer. The
      // error is held, not printed, so an issue that fails too reports only
      // its own error.
      this.listStatusHistories(key).catch(asError),
      // Absent on failure for the same reason: an empty list would claim the
      // issue has no Children.
      this.listChildren(key).catch(asError),
    ]);

    const issue = mapIssue(response, this.projects, this.links);
    if (histories instanceof Error) {
      console.error(`statusSince unavailable: ${histories.message}`);
    } else {
      issue.statusSince = statusSinceFrom(histories, issue.created);
    }
    if (children instanceof Error) {
      console.error(`children unavailable: ${children.message}`);
    } else {
      issue.children = children;
    }
    return issue;
  }

  /**
   * Every direct Child, Done ones included, never capped: a list cut short
   * would make the Parent read as further along than it is.
   */
  private async listChildren(key: string): Promise<IssueChild[]> {
    const issues = await this.searchAll(`parent = ${key} ORDER BY key ASC`);
    return issues.map((issue) =>
      childOf(mapIssue(issue, this.projects, this.links))
    );
  }

  /**
   * Every change to the issue's status, paginated to completion. The embedded
   * `expand=changelog` stops at 100 entries of any field, so on a long-lived
   * issue it need not reach the last Transition; bulkfetch filters to status
   * on Jira's side and pages through the rest.
   */
  private async listStatusHistories(
    key: string,
  ): Promise<JiraChangeHistory[]> {
    const histories: JiraChangeHistory[] = [];
    let nextPageToken: string | undefined;

    do {
      const response = await this.request<JiraBulkChangelogResponse>(
        "/rest/api/3/changelog/bulkfetch",
        {
          method: "POST",
          body: JSON.stringify({
            issueIdsOrKeys: [key],
            fieldIds: ["status"],
            maxResults: 1000,
            nextPageToken,
          }),
        },
      );
      for (const log of response.issueChangeLogs ?? []) {
        histories.push(...(log.changeHistories ?? []));
      }
      nextPageToken = response.nextPageToken;
    } while (nextPageToken);

    return histories;
  }

  async search(jql: string, maxResults = 50): Promise<JiraIssue[]> {
    const response = await this.request<JiraSearchResponse>(
      "/rest/api/3/search/jql",
      {
        method: "POST",
        body: JSON.stringify({
          jql,
          maxResults,
          fields: searchFields(this.projects),
        }),
      },
    );

    return response.issues.map((issue) =>
      mapIssue(issue, this.projects, this.links)
    );
  }

  /**
   * Every issue the JQL matches, in its order and unmapped, paginated to
   * completion: an order cut off at a page boundary is a different order.
   */
  async searchAll(jql: string): Promise<JiraIssueResponse[]> {
    const issues: JiraIssueResponse[] = [];
    let nextPageToken: string | undefined;

    do {
      const response = await this.request<JiraSearchResponse>(
        "/rest/api/3/search/jql",
        {
          method: "POST",
          body: JSON.stringify({
            jql,
            maxResults: 100,
            fields: searchFields(this.projects),
            nextPageToken,
          }),
        },
      );

      issues.push(...response.issues);
      nextPageToken = response.nextPageToken;
    } while (nextPageToken);

    return issues;
  }

  async listEpics(projectKey: string): Promise<JiraIssue[]> {
    const jql =
      `project = ${projectKey} AND issuetype = Epic ORDER BY updated DESC`;

    return await this.search(jql);
  }

  async getIssueFields(
    issueKey: string,
    fields: string[],
  ): Promise<Record<string, unknown>> {
    const params = new URLSearchParams({ fields: fields.join(",") });
    const response = await this.request<JiraIssueFieldsResponse>(
      `/rest/api/3/issue/${encodeURIComponent(issueKey)}?${params.toString()}`,
      {
        method: "GET",
      },
    );

    return response.fields ?? {};
  }

  async getFieldOptions(fieldId: string): Promise<JiraFieldOption[]> {
    const contexts = await this.request<JiraFieldContextResponse>(
      `/rest/api/3/field/${encodeURIComponent(fieldId)}/context`,
      {
        method: "GET",
      },
    );

    const contextId = contexts.values?.[0]?.id;
    if (!contextId) {
      return [];
    }

    const options = await this.request<JiraFieldOptionResponse>(
      `/rest/api/3/field/${
        encodeURIComponent(fieldId)
      }/context/${contextId}/option`,
      {
        method: "GET",
      },
    );

    return options.values ?? [];
  }

  async listBoards(projectKey: string): Promise<JiraBoard[]> {
    const params = new URLSearchParams({ projectKeyOrId: projectKey });
    const response = await this.request<JiraBoardResponse>(
      `/rest/agile/1.0/board?${params.toString()}`,
      {
        method: "GET",
      },
    );

    return response.values ?? [];
  }

  async listActiveSprints(boardId: number): Promise<JiraSprint[]> {
    const params = new URLSearchParams({ state: "active" });
    const response = await this.request<JiraSprintResponse>(
      `/rest/agile/1.0/board/${boardId}/sprint?${params.toString()}`,
      {
        method: "GET",
      },
    );

    return response.values ?? [];
  }

  /**
   * The board's Open Sprints. Jira returns them active first, then future in
   * the board's own sequence, which is the order Board order groups by.
   */
  async listOpenSprints(boardId: number): Promise<JiraSprint[]> {
    const sprints: JiraSprint[] = [];
    let startAt = 0;

    while (true) {
      const params = new URLSearchParams({
        state: "active,future",
        startAt: startAt.toString(),
      });
      const response = await this.request<JiraSprintResponse>(
        `/rest/agile/1.0/board/${boardId}/sprint?${params.toString()}`,
        { method: "GET" },
      );

      const page = response.values ?? [];
      sprints.push(...page);

      if (response.isLast !== false || page.length === 0) break;
      startAt += page.length;
    }

    return sprints;
  }

  /** The board's Open Sprint ids, in the order `listOpenSprints` gives them. */
  async listOpenSprintIds(boardId: number): Promise<number[]> {
    return (await this.listOpenSprints(boardId)).map((sprint) => sprint.id);
  }

  /** The board's filter, and whether dragging orders it at all. */
  async getBoardConfiguration(boardId: number): Promise<BoardConfiguration> {
    const response = await this.request<JiraBoardConfigurationResponse>(
      `/rest/agile/1.0/board/${boardId}/configuration`,
      { method: "GET" },
    );

    if (!response.filter?.id) {
      throw new Error(`Jira reported no filter for board ${boardId}.`);
    }

    return {
      filterId: response.filter.id,
      ranked: response.ranking?.rankCustomFieldId !== undefined,
    };
  }

  async listLabels(): Promise<string[]> {
    const labels: string[] = [];
    let startAt = 0;

    while (true) {
      const params = new URLSearchParams({
        startAt: startAt.toString(),
        maxResults: "1000",
      });
      const response = await this.request<JiraLabelResponse>(
        `/rest/api/3/label?${params.toString()}`,
        {
          method: "GET",
        },
      );

      if (response.values) {
        labels.push(...response.values);
      }

      if (response.isLast) {
        break;
      }

      const pageSize = response.maxResults ?? response.values?.length ?? 0;
      if (pageSize === 0) {
        break;
      }

      startAt += pageSize;
      if (response.total && startAt >= response.total) {
        break;
      }
    }

    return labels;
  }

  /**
   * The authenticated user's account id. Jira Cloud omits `emailAddress` from
   * user objects under default profile visibility, so a Worklog's author is
   * matched by account id rather than against the configured email.
   */
  async getMyAccountId(): Promise<string> {
    const response = await this.request<{ accountId?: string }>(
      "/rest/api/3/myself",
      { method: "GET" },
    );

    if (!response.accountId) {
      // Silence here would empty the day rather than fail it, and an empty day
      // is what `wrapup` proposes logging a second time — see docs/adr/0008.
      throw new Error(
        "Jira did not report the authenticated user's account id.",
      );
    }

    return response.accountId;
  }

  /** Every Worklog on an issue, by any author. Filtering is the caller's. */
  async listIssueWorklogs(
    issueKey: string,
    started?: StartedWindow,
  ): Promise<JiraWorklogEntry[]> {
    const query = started
      ? `?startedAfter=${started.startedAfter}&startedBefore=${started.startedBefore}`
      : "";
    const response = await this.request<{ worklogs?: JiraWorklogEntry[] }>(
      `/rest/api/3/issue/${encodeURIComponent(issueKey)}/worklog${query}`,
      { method: "GET" },
    );

    return response.worklogs ?? [];
  }

  async addWorklog(input: WorklogInput): Promise<JiraWorklogResponse> {
    const response = await this.request<JiraWorklogResponse>(
      worklogPath(input.issueKey),
      {
        method: "POST",
        body: JSON.stringify(worklogBody(input)),
      },
    );

    return response;
  }

  /** Remove a Worklog. The caller has already established it may be removed. */
  async deleteWorklog(issueKey: string, worklogId: string): Promise<void> {
    await this.request<unknown>(
      worklogPath(issueKey, worklogId),
      { method: "DELETE" },
    );
  }

  /**
   * Every Comment on the issue, oldest first. Paginated to completion: a
   * partial history read as a whole one is the failure ADR 0004 is about.
   */
  async listComments(issueKey: string): Promise<JiraComment[]> {
    const comments: JiraComment[] = [];
    let startAt = 0;

    while (true) {
      const params = new URLSearchParams({
        startAt: startAt.toString(),
        maxResults: "100",
        orderBy: "created",
      });
      const response = await this.request<JiraCommentsResponse>(
        `/rest/api/3/issue/${
          encodeURIComponent(issueKey)
        }/comment?${params.toString()}`,
        { method: "GET" },
      );

      const page = response.comments ?? [];
      comments.push(
        ...page.map((comment) => mapComment(comment, this.links)),
      );

      if (page.length === 0) break;

      startAt += page.length;
      if (response.total !== undefined && startAt >= response.total) break;
    }

    return comments;
  }

  /**
   * Every Attachment on the issue, in Jira's order (oldest first). Jira holds
   * Comment attachments on the issue too, so this is all of them.
   */
  async listAttachments(issueKey: string): Promise<Attachment[]> {
    const fields = await this.getIssueFields(issueKey, ["attachment"]);
    const attachments = fields.attachment as
      | JiraAttachmentResponse[]
      | undefined;

    return (attachments ?? []).map(mapAttachment);
  }

  /** An Attachment's content, whole. Attachments never change, so neither do these bytes. */
  downloadAttachment(id: string): Promise<Uint8Array> {
    return this.requestBytes(
      `/rest/api/3/attachment/content/${encodeURIComponent(id)}`,
    );
  }

  /** Append a Comment. Jira returns the Comment it created, id and all. */
  async addComment(
    issueKey: string,
    body: Record<string, unknown>,
  ): Promise<JiraComment> {
    const response = await this.request<JiraCommentResponse>(
      `/rest/api/3/issue/${encodeURIComponent(issueKey)}/comment`,
      {
        method: "POST",
        body: JSON.stringify({ body }),
      },
    );

    return mapComment(response, this.links);
  }

  /**
   * One Comment as Jira holds it, body still in ADF. The caller needs the raw
   * document to decide whether ergon can rewrite it, and the raw `visibility`
   * to hand back unchanged.
   */
  async getComment(
    issueKey: string,
    commentId: string,
  ): Promise<JiraCommentResponse> {
    return await this.request<JiraCommentResponse>(
      `/rest/api/3/issue/${encodeURIComponent(issueKey)}/comment/${
        encodeURIComponent(commentId)
      }`,
      { method: "GET" },
    );
  }

  /**
   * Replace a Comment's body. `visibility` is echoed back from the fetched
   * Comment rather than omitted: the reported way to unrestrict a comment is to
   * drop the key, so omitting it would widen who can see a note on a 200.
   */
  async updateComment(input: {
    issueKey: string;
    commentId: string;
    body: Record<string, unknown>;
    visibility?: JiraCommentResponse["visibility"];
  }): Promise<JiraComment> {
    const payload: Record<string, unknown> = { body: input.body };

    if (input.visibility) {
      payload.visibility = input.visibility;
    }

    const response = await this.request<JiraCommentResponse>(
      `/rest/api/3/issue/${encodeURIComponent(input.issueKey)}/comment/${
        encodeURIComponent(input.commentId)
      }`,
      {
        method: "PUT",
        body: JSON.stringify(payload),
      },
    );

    return mapComment(response, this.links);
  }

  async getTransitions(issueKey: string): Promise<JiraTransition[]> {
    const response = await this.request<JiraTransitionsResponse>(
      `/rest/api/3/issue/${encodeURIComponent(issueKey)}/transitions`,
      { method: "GET" },
    );
    return response.transitions;
  }

  /** Update an issue in place. `fields` is sent as-is, so callers send only
   * what they mean to change — Jira leaves anything absent alone. */
  async updateIssue(
    issueKey: string,
    fields: Record<string, unknown>,
  ): Promise<void> {
    await this.request<unknown>(
      `/rest/api/3/issue/${encodeURIComponent(issueKey)}`,
      {
        method: "PUT",
        body: JSON.stringify({ fields }),
      },
    );
  }

  /**
   * The issue's raw Links, which carry the link ids removal needs. Fetching
   * these also settles whether the issue exists before anything is written.
   */
  async getIssueLinks(issueKey: string): Promise<JiraIssueLink[]> {
    const fields = await this.getIssueFields(issueKey, ["issuelinks"]);

    return (fields.issuelinks as JiraIssueLink[] | undefined) ?? [];
  }

  async getIssueSummary(issueKey: string): Promise<string> {
    const fields = await this.getIssueFields(issueKey, ["summary"]);

    return (fields.summary as string | undefined) ?? "";
  }

  /**
   * Create a Link. Jira treats a duplicate as a silent no-op — it answers 201
   * with an empty body and creates nothing — so callers that want to report
   * accurately have to check for the Link first.
   */
  async createIssueLink(body: Record<string, unknown>): Promise<void> {
    await this.request<unknown>("/rest/api/3/issueLink", {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  async deleteIssueLink(linkId: string): Promise<void> {
    await this.request<unknown>(
      `/rest/api/3/issueLink/${encodeURIComponent(linkId)}`,
      { method: "DELETE" },
    );
  }

  async transitionIssue(issueKey: string, transitionId: string): Promise<void> {
    await this.request<unknown>(
      `/rest/api/3/issue/${encodeURIComponent(issueKey)}/transitions`,
      {
        method: "POST",
        body: JSON.stringify({ transition: { id: transitionId } }),
      },
    );
  }

  private async request<T>(
    path: string,
    init: RequestInit,
  ): Promise<T> {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (init.body) headers["Content-Type"] = "application/json";

    const response = await this.send(path, { ...init, headers });

    const text = await response.text();
    if (!text) return undefined as T;
    return JSON.parse(text) as T;
  }

  /**
   * `request` without the JSON: the body comes back as bytes. Jira answers an
   * Attachment's content with a 303 to Atlassian's media host, whose URL
   * carries its own token; fetch follows it and drops `Authorization` on the
   * way, which that host does not need.
   */
  private async requestBytes(path: string): Promise<Uint8Array> {
    const response = await this.send(path, { method: "GET" });
    return new Uint8Array(await response.arrayBuffer());
  }

  /** One authenticated call, refusing any answer that is not a success. */
  private async send(path: string, init: RequestInit): Promise<Response> {
    const headers = new Headers(init.headers);
    const auth = btoa(`${this.email}:${this.apiToken}`);
    headers.set("Authorization", `Basic ${auth}`);

    const response = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers,
    });

    if (!response.ok) {
      const body = await response.text();
      throw new Error(requestFailure(response.status, body));
    }

    return response;
  }
}

/**
 * An issue as ergon hands it out, and so the `--json` contract both `ergon get`
 * and `ergon ls` are read through. Exported for the same reason `mapComment` is:
 * a contract gets tests.
 *
 * Which fields are Absent is decided here, from the raw payload and the
 * project's declared field ids alone, so the decision stays pure.
 */
export function mapIssue(
  issue: JiraIssueResponse,
  projects: Record<string, ProjectDefaults>,
  links?: ProjectLinks,
): JiraIssue {
  const fields = issue.fields ?? {} as JiraIssueFields;
  const raw = fields as unknown as Record<string, unknown>;
  const description = renderAdf(fields.description, links);
  const fieldIds = projects[fields.project?.key ?? ""]?.fields;

  const mapped: JiraIssue = {
    id: issue.id,
    key: issue.key,
    summary: fields.summary ?? "",
    // An empty document and an absent field are both "no body". Jira itself
    // makes no distinction — clearing a description writes null.
    description: description.text.length > 0 ? description.text : null,
    descriptionDegraded: description.degraded,
    status: fields.status?.name ?? "",
    statusCategory: fields.status?.statusCategory?.key ?? "",
    issueType: fields.issuetype?.name ?? "",
    projectKey: fields.project?.key ?? "",
    parentKey: fields.parent?.key ?? null,
    parentSummary: fields.parent?.fields.summary ?? null,
    assignee: fields.assignee?.displayName ?? null,
    labels: fields.labels ?? [],
    created: fields.created ?? "",
    updated: fields.updated ?? "",
    timeSpentSeconds: fields.timetracking?.timeSpentSeconds ?? null,
    originalEstimateSeconds: fields.timetracking?.originalEstimateSeconds ??
      null,
    priority: fields.priority?.name ?? null,
    dueDate: fields.duedate ?? null,
  };

  // Absent unless it was fetched: a key that is missing says "ergon did not
  // look", which is never what an empty array or a null should be read as.
  // A Reporter Jira will not name is Absent too, so it never reads as nobody.
  if ("reporter" in raw) {
    const reporter = fields.reporter;
    if (!reporter) mapped.reporter = null;
    else if (reporter.displayName) mapped.reporter = reporter.displayName;
  }

  if ("issuelinks" in raw) {
    mapped.links = renderLinks(fields.issuelinks);
  }

  if (fieldIds?.sprintFieldId) {
    mapped.sprints = issueSprints(raw[fieldIds.sprintFieldId]);
  }

  if (fieldIds?.clientSowFieldId) {
    mapped.clientSow = optionDisplayValue(raw[fieldIds.clientSowFieldId]);
  }

  return mapped;
}

const GET_ONLY = "get only (Absent from ls and search).";

export const ISSUE_JSON_FIELDS: readonly JsonField[] = [
  { key: "id", type: "string", meaning: "Jira's own id." },
  { key: "key", type: "string" },
  { key: "summary", type: "string" },
  {
    key: "description",
    type: "string|null",
    meaning: "The Description as markdown; null when the issue has none.",
  },
  {
    key: "descriptionDegraded",
    type: "string[]",
    meaning: "Node types whose structure the Description lost being read out.",
  },
  { key: "status", type: "string" },
  {
    key: "statusCategory",
    type: "string",
    meaning: "`new`, `indeterminate` or `done`.",
  },
  { key: "issueType", type: "string" },
  { key: "projectKey", type: "string" },
  {
    key: "parentKey",
    type: "string|null",
    meaning: "The Parent's key, Epic or not; null when it has no Parent.",
  },
  {
    key: "parentSummary",
    type: "string|null",
    meaning: "The Parent's summary; null when it has no Parent.",
  },
  {
    key: "assignee",
    type: "string|null",
    meaning: "The Assignee's display name; null when unassigned.",
  },
  { key: "labels", type: "string[]" },
  { key: "created", type: "string", meaning: "Jira's own timestamp." },
  { key: "updated", type: "string", meaning: "Jira's own timestamp." },
  {
    key: "timeSpentSeconds",
    type: "number|null",
    meaning: "Logged time; null when Jira reports none.",
  },
  {
    key: "originalEstimateSeconds",
    type: "number|null",
    meaning: "null when the issue has no estimate.",
  },
  { key: "priority", type: "string|null", meaning: "The Priority name." },
  { key: "dueDate", type: "string|null", meaning: "YYYY-MM-DD." },
  {
    key: "reporter",
    type: "string|null",
    meaning: "The Reporter's display name; null when Jira reports none.",
    absent:
      `${GET_ONLY} Absent from get when profile visibility hides the name.`,
  },
  {
    key: "links",
    type: "Link[]",
    absent: GET_ONLY,
    fields: [
      {
        key: "id",
        type: "string",
        meaning: "Jira's id for the Link itself, for removing it by hand.",
      },
      {
        key: "phrase",
        type: "string",
        meaning: "How the Link reads from this issue.",
      },
      { key: "key", type: "string" },
      { key: "summary", type: "string" },
      { key: "status", type: "string" },
    ],
  },
  {
    key: "sprints",
    type: "Sprint[]",
    meaning: "Every Sprint the issue was in, in the board's order.",
    absent: "Absent if the project has no sprint field id.",
    fields: [
      { key: "name", type: "string" },
      {
        key: "state",
        type: "string",
        meaning: "`active`, `closed` or `future`.",
      },
    ],
  },
  {
    key: "clientSow",
    type: "string|null",
    meaning: "The Client SOW's display value.",
    absent: "Absent if the project has no Client SOW field id.",
  },
  {
    key: "statusSince",
    type: "string",
    meaning:
      "When the issue entered its status (its last Transition, or created), UTC.",
    absent: `${GET_ONLY} Absent from get when the changelog could not be read.`,
  },
  {
    key: "children",
    type: "Child[]",
    meaning: "Every direct Child, Done ones included.",
    absent:
      `${GET_ONLY} Absent from get when the Children could not be searched.`,
    fields: [
      { key: "key", type: "string" },
      { key: "summary", type: "string" },
      { key: "issueType", type: "string" },
      { key: "status", type: "string" },
      {
        key: "statusCategory",
        type: "string",
        meaning: "`new`, `indeterminate` or `done`.",
      },
      {
        key: "assignee",
        type: "string|null",
        meaning: "null when unassigned.",
      },
    ],
  },
];

/** An issue as it appears in its Parent's list of Children. */
export function childOf(issue: JiraIssue): IssueChild {
  return {
    key: issue.key,
    summary: issue.summary,
    issueType: issue.issueType,
    status: issue.status,
    statusCategory: issue.statusCategory,
    assignee: issue.assignee,
  };
}

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

/**
 * When the issue entered the status it shows: its last Transition, or its
 * creation if it has never had one. Always UTC ISO 8601, because bulkfetch
 * reports a Transition as an instant with no offset to spell it in, and one
 * field should not come in two spellings.
 */
export function statusSinceFrom(
  histories: JiraChangeHistory[],
  created: string,
): string {
  // A remap that keeps the name is not a Transition; see the glossary.
  const transitions = histories.filter((history) =>
    history.items.some((item) =>
      item.fieldId === "status" && item.fromString !== item.toString
    )
  );

  if (transitions.length === 0) return new Date(created).toISOString();

  const latest = Math.max(...transitions.map((history) => history.created));
  return new Date(latest).toISOString();
}

/**
 * The Sprints an issue carries, in the order Jira returned them — which is the
 * board's order and not chronology, so nothing here sorts or picks one.
 */
function issueSprints(value: unknown): IssueSprint[] {
  if (!Array.isArray(value)) return [];

  return value.map((sprint) => {
    const record = (sprint ?? {}) as Record<string, unknown>;

    return {
      name: typeof record.name === "string" ? record.name : "",
      state: typeof record.state === "string" ? record.state : "",
    };
  });
}

/** A single-select custom field's display value, however Jira shaped it. */
function optionDisplayValue(value: unknown): string | null {
  if (typeof value === "string") return value;

  if (value && typeof value === "object") {
    const option = value as Record<string, unknown>;
    if (typeof option.value === "string") return option.value;
  }

  return null;
}

export interface StartedWindow {
  startedAfter: number;
  startedBefore: number;
}

export interface WorklogInput {
  issueKey: string;
  timeSpentSeconds: number;
  startedAt?: string;
  comment?: Record<string, unknown>;
}

/**
 * The path a Worklog is written or removed at. Both directions pass
 * `notifyUsers=false`: writing and removing are ergon's own bookkeeping, and an
 * issue's watchers do not need an email because a timer was corrected.
 *
 * A removal passes `adjustEstimate=leave`, which is not Jira's default and is
 * deliberate. Jira's default adds the removed time to the issue's remaining
 * estimate unconditionally, while logging only subtracts down to a floor of
 * zero, so on an issue carrying no estimate the two do not cancel: measured on
 * this instance, logging 1m moved the remaining estimate from absent to zero
 * and removing that worklog moved it to 1m. Remove-then-re-log would ratchet an
 * invented estimate upward on every correction. See
 * [ADR 0011](../../docs/adr/0011-a-worklog-is-removed-and-re-logged.md).
 */
export function worklogPath(issueKey: string, worklogId?: string): string {
  const issue = `/rest/api/3/issue/${encodeURIComponent(issueKey)}`;

  if (worklogId === undefined) {
    return `${issue}/worklog?notifyUsers=false`;
  }

  return `${issue}/worklog/${
    encodeURIComponent(worklogId)
  }?notifyUsers=false&adjustEstimate=leave`;
}

/**
 * The POST body for `/rest/api/3/issue/{key}/worklog`. The comment travels as
 * ADF: a bare string makes Jira reject the whole worklog as null.
 */
export function worklogBody(input: WorklogInput): Record<string, unknown> {
  const body: Record<string, unknown> = {
    timeSpentSeconds: input.timeSpentSeconds,
  };
  if (input.startedAt) {
    body.started = input.startedAt;
  }
  if (input.comment) {
    body.comment = input.comment;
  }
  return body;
}

export function formatJiraDate(date: Date): string {
  const pad = (value: number, size = 2): string =>
    String(value).padStart(size, "0");
  const offsetMinutes = -date.getTimezoneOffset();
  const offsetSign = offsetMinutes >= 0 ? "+" : "-";
  const offsetHours = pad(Math.floor(Math.abs(offsetMinutes) / 60));
  const offsetMins = pad(Math.abs(offsetMinutes) % 60);

  return [
    date.getFullYear(),
    "-",
    pad(date.getMonth() + 1),
    "-",
    pad(date.getDate()),
    "T",
    pad(date.getHours()),
    ":",
    pad(date.getMinutes()),
    ":",
    pad(date.getSeconds()),
    ".",
    pad(date.getMilliseconds(), 3),
    offsetSign,
    offsetHours,
    offsetMins,
  ].join("");
}

/** A Comment as ergon hands it out, and the `ergon comments --json` contract. */
export function mapComment(
  comment: JiraCommentResponse,
  links?: ProjectLinks,
): JiraComment {
  const body = renderAdf(comment.body, links);
  const mapped: JiraComment = {
    id: comment.id,
    body: body.text,
    bodyDegraded: body.degraded,
    created: comment.created ?? "",
    updated: comment.updated ?? "",
    visibility: comment.visibility?.type && comment.visibility.value
      ? { type: comment.visibility.type, value: comment.visibility.value }
      : null,
  };

  // Absent rather than empty, so a hidden author never reads as a real one.
  const author = comment.author?.displayName;
  if (author) mapped.author = author;

  return mapped;
}

export const COMMENT_JSON_FIELDS: readonly JsonField[] = [
  {
    key: "id",
    type: "string",
    meaning: "Jira's own id, and the only handle for editing the Comment.",
  },
  { key: "body", type: "string", meaning: "The body as markdown." },
  {
    key: "bodyDegraded",
    type: "string[]",
    meaning:
      "Node and mark types whose structure the body lost being read out.",
  },
  { key: "created", type: "string", meaning: "Jira's own timestamp." },
  { key: "updated", type: "string", meaning: "Jira's own timestamp." },
  {
    key: "visibility",
    type: "Visibility|null",
    meaning: "Who the Comment is restricted to; null when unrestricted.",
    fields: [
      { key: "type", type: "string", meaning: "`role` or `group`." },
      { key: "value", type: "string", meaning: "The role or group name." },
    ],
  },
  {
    key: "author",
    type: "string",
    meaning: "The author's display name.",
    absent: "Absent when profile visibility hides it.",
  },
];

export const ATTACHMENT_JSON_FIELDS: readonly JsonField[] = [
  {
    key: "id",
    type: "string",
    meaning: "Jira's own id; it names the same bytes for as long as it exists.",
  },
  {
    key: "filename",
    type: "string",
    meaning: "Jira's filename, unsanitized. Not unique on an issue.",
  },
  { key: "mimeType", type: "string" },
  { key: "size", type: "number", meaning: "In bytes." },
  { key: "created", type: "string", meaning: "Jira's own timestamp." },
  {
    key: "author",
    type: "string",
    meaning: "The author's display name.",
    absent: "Absent when profile visibility hides it.",
  },
  {
    key: "path",
    type: "string",
    meaning: "Where --download wrote the file, absolute.",
    absent: "Absent unless --download wrote the file in this run.",
  },
];

/**
 * An Attachment as ergon hands it out, and the `ergon attachments --json`
 * contract. Jira's content and thumbnail URLs are dropped: both need ergon's
 * credentials, so a reader could not use them.
 */
export function mapAttachment(attachment: JiraAttachmentResponse): Attachment {
  const mapped: Attachment = {
    id: attachment.id,
    filename: attachment.filename ?? "",
    mimeType: attachment.mimeType ?? "",
    size: attachment.size ?? 0,
    created: attachment.created ?? "",
  };

  // Absent rather than empty, so a hidden author never reads as a real one.
  const author = attachment.author?.displayName;
  if (author) mapped.author = author;

  return mapped;
}

/**
 * Jira reports failures in an `errorMessages` array. Surfacing that alone keeps
 * HTTP plumbing out of what the operator reads; anything else falls back to the
 * raw body, which is ugly but never lies.
 */
function requestFailure(status: number, body: string): string {
  try {
    const parsed = JSON.parse(body) as { errorMessages?: string[] };
    const messages = parsed.errorMessages ?? [];

    if (messages.length > 0) return messages.join(" ");
  } catch {
    // Not JSON at all, so there is nothing to unwrap.
  }

  return `Jira API request failed (${status}): ${body}`;
}
