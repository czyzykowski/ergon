import type { JiraIssueResponse, JiraSearchResponse } from "../src/api/jira.ts";
import { loadScenario, substitute } from "./replay/scenario.ts";

const RECORDED_SITE = "https://ergon.example";

async function recordedAnswer(
  scenario: string,
  exchange: number,
): Promise<unknown> {
  const { exchanges } = await loadScenario(scenario);
  return substitute(exchanges[exchange]?.response.body, RECORDED_SITE);
}

export async function recordedIssue(
  scenario: string,
): Promise<JiraIssueResponse> {
  return await recordedAnswer(scenario, 0) as JiraIssueResponse;
}

export async function recordedSearch(
  scenario: string,
): Promise<JiraIssueResponse[]> {
  return (await recordedAnswer(scenario, 0) as JiraSearchResponse).issues;
}
