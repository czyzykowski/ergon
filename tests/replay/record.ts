import { type Run, spawnErgon, withTestHome } from "../run_ergon.ts";
import {
  type Exchange,
  loadScenario,
  normalise,
  parseBody,
  recordedRequest,
  saveScenario,
  type Scenario,
  scenarioPath,
} from "./scenario.ts";
import { FREE_SITE_PROJECT, replay } from "./server.ts";

const FREE_SITE = "https://ergontest.atlassian.net";

const RECORDED_HEADERS = ["content-type", "retry-after", "location"];

const HEADERS_THE_PROXY_SETS = [
  "host",
  "authorization",
  "content-length",
  "accept-encoding",
  "connection",
];

const HEADERS_FETCH_HAS_UNDONE = ["content-encoding", "content-length"];

if (import.meta.main) {
  await record(Deno.args);
}

async function record([name, ...args]: string[]): Promise<void> {
  if (name === undefined) {
    throw new Error("Usage: deno task record <name> [ergon arguments...]");
  }
  const liveCommand = args.length > 0 ? args : await storedCommand(name);
  const authorization = authorizationFromEnv();

  const live = await runLive(liveCommand, authorization);
  const unchecked: Scenario = {
    ...normalise({
      siteUrl: FREE_SITE,
      projectKeys: [FREE_SITE_PROJECT.key],
      command: liveCommand,
      exchanges: live.exchanges,
    }),
    liveCommand,
    code: live.run.code,
    stdout: "",
    stderr: "",
  };

  const replayed = await replay(unchecked);
  if (replayed.code !== live.run.code) {
    throw new Error(
      `The live run exited ${live.run.code} and its replay ${replayed.code}:\n${replayed.stderr}`,
    );
  }

  const scenario: Scenario = {
    command: unchecked.command,
    liveCommand,
    code: replayed.code,
    stdout: replayed.stdout,
    stderr: replayed.stderr,
    exchanges: unchecked.exchanges,
  };
  refuseLeaks(scenario, await privateValues(authorization));
  await saveScenario(name, scenario);

  console.log(
    `${
      scenarioPath(name)
    }: ${scenario.exchanges.length} exchanges, exit ${scenario.code}`,
  );
}

async function storedCommand(name: string): Promise<string[]> {
  const stored = await loadScenario(name);
  if (stored.handEdited !== undefined) {
    throw new Error(
      `${name} is hand edited (${stored.handEdited}), and re-recording would undo that.`,
    );
  }
  return stored.liveCommand;
}

function authorizationFromEnv(): string {
  const email = Deno.env.get("ERGON_RECORD_EMAIL");
  const token = Deno.env.get("ERGON_RECORD_TOKEN");
  if (!email || !token) {
    throw new Error("Set ERGON_RECORD_EMAIL and ERGON_RECORD_TOKEN.");
  }
  return `Basic ${btoa(`${email}:${token}`)}`;
}

async function runLive(
  command: string[],
  authorization: string,
): Promise<{ run: Run; exchanges: Exchange[] }> {
  const arrivals: Promise<Exchange>[] = [];
  await using proxy = Deno.serve(
    { hostname: "127.0.0.1", port: 0, onListen: () => {} },
    async (request) => {
      const forwarded = forward(request, authorization);
      arrivals.push(forwarded.then(({ exchange }) => exchange));
      return (await forwarded).response;
    },
  );

  const run = await withTestHome(
    (env) => spawnErgon(env, command),
    `http://127.0.0.1:${proxy.addr.port}`,
    FREE_SITE_PROJECT,
  );
  return { run, exchanges: await Promise.all(arrivals) };
}

async function forward(
  request: Request,
  authorization: string,
): Promise<{ exchange: Exchange; response: Response }> {
  const url = new URL(request.url);
  const sent = (await request.text()).replaceAll(url.origin, FREE_SITE);
  const body = sent === "" ? undefined : sent;
  const recorded = await recordedRequest(
    new Request(request.url, { method: request.method, body }),
  );
  const headers = new Headers(request.headers);
  for (const name of HEADERS_THE_PROXY_SETS) headers.delete(name);
  headers.set("authorization", authorization);

  const answer = await fetch(`${FREE_SITE}${url.pathname}${url.search}`, {
    method: request.method,
    headers,
    body,
    redirect: "manual",
  });
  const text = await answer.text();

  const passedOn = new Headers(answer.headers);
  for (const name of HEADERS_FETCH_HAS_UNDONE) passedOn.delete(name);
  return {
    exchange: {
      request: recorded,
      response: {
        status: answer.status,
        headers: Object.fromEntries(
          [...answer.headers].filter(([name]) =>
            RECORDED_HEADERS.includes(name)
          ),
        ),
        body: parseBody(text),
      },
    },
    response: new Response(text === "" ? null : text, {
      status: answer.status,
      headers: passedOn,
    }),
  };
}

async function privateValues(
  authorization: string,
): Promise<[string, string][]> {
  const answer = await fetch(`${FREE_SITE}/rest/api/3/myself`, {
    headers: { authorization, accept: "application/json" },
  });
  const myself = await answer.json();

  return [
    ["the free site's host", new URL(FREE_SITE).host],
    ["the account's email", myself.emailAddress],
    ["the account's id", myself.accountId],
    ["the account's id in a URL", encodeURIComponent(myself.accountId)],
    ["the account's name", myself.displayName],
    ...Object.values<string>(myself.avatarUrls ?? {}).map((
      url,
    ): [string, string] => ["the account's avatar", url]),
  ];
}

function refuseLeaks(
  scenario: Scenario,
  values: [string, string][],
): void {
  const text = JSON.stringify(scenario);
  const leaks = values.filter(([, value]) => value && text.includes(value));
  if (leaks.length > 0) {
    throw new Error(
      `Not written: the scenario still holds ${
        [...new Set(leaks.map(([what]) => what))].join(", ")
      }.`,
    );
  }
}
