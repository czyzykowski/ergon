import { equal } from "testing/asserts.ts";
import {
  type Run,
  spawnErgon,
  type TestProject,
  withTestHome,
} from "../run_ergon.ts";
import {
  bodyText,
  type Exchange,
  loadScenario,
  type RecordedRequest,
  recordedRequest,
  type RecordedResponse,
  type Scenario,
  substitute,
} from "./scenario.ts";

export type Fault =
  | { kind: "stall" }
  | { kind: "drop" }
  | { kind: "truncate" }
  | { kind: "status"; status: number; body?: string; retryAfter?: string };

export interface FaultAt {
  exchange: number;
  fault: Fault;
  times?: number;
}

export interface Replay extends AsyncDisposable {
  url: string;
  received: RecordedRequest[];
}

export const FREE_SITE_PROJECT: TestProject = {
  key: "SCRUM",
  sprintFieldId: "customfield_10020",
};

interface Waiting extends Exchange {
  index: number;
}

export function startReplay(
  scenario: Scenario,
  faults: readonly FaultAt[] = [],
): Replay {
  const received: RecordedRequest[] = [];
  const unrecorded: string[] = [];
  const faultsLeft = faults.map((at) => ({ ...at, left: at.times ?? 1 }));
  const disposing = Promise.withResolvers<void>();

  const server = Deno.serve(
    { hostname: "127.0.0.1", port: 0, onListen: () => {} },
    (request) => answer(request),
  );
  const url = `http://127.0.0.1:${server.addr.port}`;
  const waiting: Waiting[] = substitute(scenario.exchanges, url)
    .map((exchange, index) => ({ ...exchange, index }));

  async function answer(request: Request): Promise<Response> {
    const got = await recordedRequest(request);
    received.push(got);

    const exchange = waiting[0];
    if (exchange === undefined || !equal(exchange.request, got)) {
      unrecorded.push(unrecordedReport(got, waiting));
      return new Response("The replayed scenario did not record this request", {
        status: 501,
      });
    }

    const fault = faultsLeft.find((at) =>
      at.exchange === exchange.index && at.left > 0
    );
    if (fault) {
      fault.left -= 1;
      return await faulted(fault.fault, exchange.response, disposing.promise);
    }

    waiting.shift();
    return recorded(exchange.response);
  }

  return {
    url,
    received,
    async [Symbol.asyncDispose]() {
      disposing.resolve();
      await server.shutdown();

      const problems = [...unrecorded];
      if (waiting.length > 0) {
        problems.push(
          "Recorded exchanges were never answered:",
          ...waiting.map(({ index, request }) =>
            `  ${index}: ${requestLine(request)}`
          ),
        );
      }
      if (problems.length > 0) throw new Error(problems.join("\n"));
    },
  };
}

function recorded(response: RecordedResponse): Response {
  const text = bodyText(response.body);
  return new Response(text === "" ? null : text, {
    status: response.status,
    headers: response.headers,
  });
}

async function faulted(
  fault: Fault,
  response: RecordedResponse,
  disposing: Promise<void>,
): Promise<Response> {
  switch (fault.kind) {
    case "stall":
      await disposing;
      return dropped();
    case "drop":
      return dropped();
    case "truncate":
      return truncated(response);
    case "status":
      return new Response(fault.body ?? "", {
        status: fault.status,
        headers: fault.retryAfter === undefined
          ? {}
          : { "retry-after": fault.retryAfter },
      });
  }
}

function dropped(): Response {
  return new Response(
    new ReadableStream({
      start(controller) {
        controller.error(new Error("Connection dropped by the replay"));
      },
    }),
  );
}

function truncated(response: RecordedResponse): Response {
  const bytes = new TextEncoder().encode(bodyText(response.body));

  return new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(bytes.slice(0, bytes.length / 2));
      },
      async pull(controller) {
        await afterPendingWrites();
        controller.error(new Error("Body truncated by the replay"));
      },
    }),
    {
      status: response.status,
      headers: { ...response.headers, "content-length": `${bytes.length}` },
    },
  );
}

function afterPendingWrites(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

const REQUEST_FIELDS = ["method", "path", "query", "body"] as const;

function unrecordedReport(
  got: RecordedRequest,
  waiting: readonly Waiting[],
): string {
  const [next] = waiting;
  if (next === undefined) {
    return `Unrecorded request ${
      requestLine(got)
    }, after every recorded exchange was answered`;
  }
  const later = waiting.find(({ request }) => equal(request, got));
  if (later !== undefined) {
    return `Request ${
      requestLine(got)
    } is recorded exchange ${later.index}, but arrived while exchange ${next.index} was due`;
  }

  return [
    `Unrecorded request ${
      requestLine(got)
    }, unlike recorded exchange ${next.index} in`,
    ...REQUEST_FIELDS
      .filter((field) => !equal(got[field], next.request[field]))
      .map((field) =>
        [
          `  ${field}:`,
          `    got      ${JSON.stringify(got[field])}`,
          `    recorded ${JSON.stringify(next.request[field])}`,
        ].join("\n")
      ),
  ].join("\n");
}

function requestLine(request: RecordedRequest): string {
  const query = new URLSearchParams(request.query).toString();
  return `${request.method} ${request.path}${query ? `?${query}` : ""}`;
}

export async function replay(
  scenario: Scenario,
  faults: readonly FaultAt[] = [],
): Promise<Run> {
  await using jira = startReplay(scenario, faults);

  const run = await withTestHome(
    (env) =>
      spawnErgon({ ...env, TZ: "UTC" }, substitute(scenario.command, jira.url)),
    jira.url,
    FREE_SITE_PROJECT,
  );

  return {
    code: run.code,
    stdout: run.stdout.replaceAll(jira.url, "{{baseUrl}}"),
    stderr: run.stderr.replaceAll(jira.url, "{{baseUrl}}"),
  };
}

export async function replayErgon(
  name: string,
  faults: readonly FaultAt[] = [],
): Promise<Run> {
  return await replay(await loadScenario(name), faults);
}
