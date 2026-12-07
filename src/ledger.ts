import { dirname, join } from "path/mod.ts";
import { resolveStatePath } from "./state.ts";

export interface Interval {
  issueKey: string;
  startedAt: string;
}

export type Opening =
  | { kind: "opened"; interval: Interval }
  | { kind: "alreadyOpen"; interval: Interval };

export interface Listing {
  intervals: Interval[];
  unreadable: string[];
}

export function resolveLedgerPath(baseDir?: string): string {
  return join(dirname(resolveStatePath(baseDir)), "timers");
}

export function intervalPath(issueKey: string, baseDir?: string): string {
  return join(resolveLedgerPath(baseDir), `${issueKey}.json`);
}

export async function openInterval(
  issueKey: string,
  now: Date,
  baseDir?: string,
): Promise<Opening> {
  const directory = resolveLedgerPath(baseDir);
  await Deno.mkdir(directory, { recursive: true });

  const interval = { issueKey, startedAt: flooredToSecond(now) };
  const scratch = await Deno.makeTempFile({ dir: directory });

  try {
    await Deno.writeTextFile(scratch, JSON.stringify(interval, null, 2));
    await Deno.link(scratch, intervalPath(issueKey, baseDir));
    return { kind: "opened", interval };
  } catch (error) {
    if (!(error instanceof Deno.errors.AlreadyExists)) throw error;
    return {
      kind: "alreadyOpen",
      interval: await requireInterval(intervalPath(issueKey, baseDir)),
    };
  } finally {
    await Deno.remove(scratch);
  }
}

export async function listIntervals(baseDir?: string): Promise<Listing> {
  const directory = resolveLedgerPath(baseDir);
  const intervals: Interval[] = [];
  const unreadable: string[] = [];

  for (const name of await intervalFileNames(directory)) {
    const text = await Deno.readTextFile(join(directory, name));

    try {
      intervals.push(parseInterval(text));
    } catch {
      unreadable.push(name);
    }
  }

  intervals.sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
  return { intervals, unreadable };
}

export async function readInterval(
  issueKey: string,
  baseDir?: string,
): Promise<Interval | undefined> {
  try {
    return await requireInterval(intervalPath(issueKey, baseDir));
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return undefined;
    throw error;
  }
}

export async function closeInterval(
  issueKey: string,
  baseDir?: string,
): Promise<void> {
  try {
    await Deno.remove(intervalPath(issueKey, baseDir));
  } catch (error) {
    if (!(error instanceof Deno.errors.NotFound)) throw error;
  }
}

async function intervalFileNames(directory: string): Promise<string[]> {
  try {
    const entries = await Array.fromAsync(Deno.readDir(directory));
    return entries.map((entry) => entry.name)
      .filter((name) => name.endsWith(".json"));
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return [];
    throw error;
  }
}

async function requireInterval(path: string): Promise<Interval> {
  const text = await Deno.readTextFile(path);

  try {
    return parseInterval(text);
  } catch {
    throw new Error(`${path} is not an Interval; fix or remove it.`);
  }
}

function parseInterval(text: string): Interval {
  const { issueKey, startedAt } = JSON.parse(text);

  if (
    typeof issueKey !== "string" || typeof startedAt !== "string" ||
    Number.isNaN(Date.parse(startedAt))
  ) {
    throw new SyntaxError("Not an Interval.");
  }

  return { issueKey, startedAt };
}

function flooredToSecond(instant: Date): string {
  return new Date(Math.floor(instant.getTime() / 1000) * 1000).toISOString();
}
