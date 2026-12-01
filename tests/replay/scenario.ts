import { fromFileUrl } from "path/mod.ts";

export interface RecordedRequest {
  method: string;
  path: string;
  query: Record<string, string>;
  body?: Body;
}

export interface RecordedResponse {
  status: number;
  headers: Record<string, string>;
  body: Body;
}

export type Body = string | Record<string, unknown> | unknown[];

export interface Exchange {
  request: RecordedRequest;
  response: RecordedResponse;
}

export interface Scenario {
  command: string[];
  liveCommand: string[];
  handEdited?: string;
  code: number;
  stdout: string;
  stderr: string;
  exchanges: Exchange[];
}

export function parseBody(text: string): Body {
  const value = jsonOrUndefined(text);
  return typeof value === "object" && value !== null
    ? value as Record<string, unknown> | unknown[]
    : text;
}

function jsonOrUndefined(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export async function recordedRequest(
  request: Request,
): Promise<RecordedRequest> {
  const url = new URL(request.url);
  const text = await request.text();

  return {
    method: request.method,
    path: url.pathname,
    query: Object.fromEntries(url.searchParams),
    ...(text === "" ? {} : { body: parseBody(text) }),
  };
}

export function bodyText(body: Body): string {
  return typeof body === "string" ? body : JSON.stringify(body);
}

const REPLAY_EPOCH = Date.UTC(2026, 0, 1);

const REPLAY_VALUES = {
  issue: (n: number) => `${n}`,
  id: (n: number) => `${10000 + n}`,
  time: (n: number) =>
    new Date(REPLAY_EPOCH + n * 60_000).toISOString().replace("Z", "+0000"),
  account: (n: number) => `account-${n}`,
  name: (n: number) => `User ${n}`,
  email: (n: number) => `user${n}@example.com`,
  avatar: (n: number) => `https://avatar.example/${n}.png`,
};

type Kind = keyof typeof REPLAY_VALUES;

export function replayValue(token: string, baseUrl: string): string {
  const parsed = /^\{\{(?:(baseUrl)|(\w+):(\d+))\}\}$/.exec(token);
  if (parsed?.[1]) return baseUrl;
  const kind = parsed?.[2];
  if (kind === undefined || !Object.hasOwn(REPLAY_VALUES, kind)) {
    throw new Error(`Unknown placeholder ${token}`);
  }
  return REPLAY_VALUES[kind as Kind](Number(parsed?.[3]));
}

export function substitute<T>(value: T, baseUrl: string): T {
  return mapStrings(
    value,
    (text) =>
      text.replace(
        /\{\{[^{}]*\}\}/g,
        (token) => replayValue(token, baseUrl),
      ),
  );
}

export interface LiveRecording {
  siteUrl: string;
  projectKeys: string[];
  command: string[];
  exchanges: Exchange[];
}

export function normalise(
  live: LiveRecording,
): Pick<Scenario, "command" | "exchanges"> {
  const replace = replacer(placeholdersOf(live));

  return {
    command: mapStrings(live.command, replace),
    exchanges: mapStrings(live.exchanges, replace),
  };
}

const DATETIME = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}[+-]\d{4}/g;

const ID = /^\d{5,}$/;

function placeholdersOf(live: LiveRecording): Map<string, string> {
  const texts = [...stringsIn([live.command, live.exchanges])];
  const objects = [...objectsIn(live.exchanges)];
  const placeholders = new Map<string, string>([[live.siteUrl, "{{baseUrl}}"]]);

  const times = texts.flatMap((text) => [...text.matchAll(DATETIME)])
    .map(([time]) => time);
  const instants = ranked(times.map((time) => Date.parse(time)));
  for (const time of times) {
    placeholders.set(time, `{{time:${instants.get(Date.parse(time))}}}`);
  }

  const keys = new RegExp(
    `(?<!\\w)(?:${live.projectKeys.join("|")})-(\\d+)(?!\\w)`,
    "g",
  );
  const issueKeys = texts.flatMap((text) => [...text.matchAll(keys)]);
  const issueNumbers = ranked(issueKeys.map(([, n]) => Number(n)));
  for (const [key, n] of issueKeys) {
    const project = key.slice(0, key.lastIndexOf("-"));
    placeholders.set(
      key,
      `${project}-{{issue:${issueNumbers.get(Number(n))}}}`,
    );
  }

  const ids = objects.map((object) => object.id)
    .filter((id) => typeof id === "string" || typeof id === "number")
    .map(String)
    .filter((id) => ID.test(id));
  const idNumbers = ranked(ids.map(Number));
  for (const id of ids) {
    placeholders.set(id, `{{id:${idNumbers.get(Number(id))}}}`);
  }

  const users = objects.filter(isUser);
  numberInOrder(placeholders, "account", users.map((user) => user.accountId));
  numberInOrder(placeholders, "email", users.map((user) => user.emailAddress));
  numberInOrder(placeholders, "name", users.map((user) => user.displayName));
  numberInOrder(
    placeholders,
    "avatar",
    users.flatMap((user) => Object.values(user.avatarUrls ?? {})),
  );

  const encoded = Array.from(
    placeholders,
    ([value, token]) => [encodeURIComponent(value), token] as const,
  );
  return new Map([...placeholders, ...encoded]);
}

interface User {
  accountId: string;
  emailAddress?: string;
  displayName?: string;
  avatarUrls?: Record<string, string>;
}

function isUser(
  object: Record<string, unknown>,
): object is User & typeof object {
  return typeof object.accountId === "string";
}

function ranked(values: number[]): Map<number, number> {
  const distinct = [...new Set(values)].sort((a, b) => a - b);
  return new Map(distinct.map((value, index) => [value, index + 1]));
}

function numberInOrder(
  placeholders: Map<string, string>,
  kind: Kind,
  values: unknown[],
): void {
  const distinct = [...new Set(values)].filter((value) =>
    typeof value === "string"
  );
  distinct.forEach((value, index) => {
    placeholders.set(value, `{{${kind}:${index + 1}}}`);
  });
}

function replacer(placeholders: Map<string, string>): (text: string) => string {
  const values = [...placeholders.keys()]
    .sort((a, b) => b.length - a.length)
    .map((value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const pattern = new RegExp(`(?<!\\w)(?:${values.join("|")})(?!\\w)`, "g");

  return (text) =>
    text.replace(pattern, (value) => placeholders.get(value) ?? value);
}

function* stringsIn(value: unknown): Generator<string> {
  if (typeof value === "string") {
    yield value;
  } else if (Array.isArray(value)) {
    for (const item of value) yield* stringsIn(item);
  } else if (typeof value === "object" && value !== null) {
    for (const [key, item] of Object.entries(value)) {
      yield key;
      yield* stringsIn(item);
    }
  }
}

function* objectsIn(value: unknown): Generator<Record<string, unknown>> {
  if (Array.isArray(value)) {
    for (const item of value) yield* objectsIn(item);
  } else if (typeof value === "object" && value !== null) {
    yield value as Record<string, unknown>;
    for (const item of Object.values(value)) yield* objectsIn(item);
  }
}

function mapStrings<T>(value: T, map: (text: string) => string): T {
  if (typeof value === "string") return map(value) as T;
  if (Array.isArray(value)) {
    return value.map((item) => mapStrings(item, map)) as T;
  }
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map((
        [key, item],
      ) => [map(key), mapStrings(item, map)]),
    ) as T;
  }
  return value;
}

const SCENARIOS = new URL("./scenarios/", import.meta.url);

export function scenarioPath(name: string): string {
  return fromFileUrl(new URL(`${name}.json`, SCENARIOS));
}

export async function loadScenario(name: string): Promise<Scenario> {
  return JSON.parse(await Deno.readTextFile(scenarioPath(name)));
}

export async function saveScenario(
  name: string,
  scenario: Scenario,
): Promise<void> {
  await Deno.writeTextFile(
    scenarioPath(name),
    `${JSON.stringify(scenario, null, 2)}\n`,
  );
}
