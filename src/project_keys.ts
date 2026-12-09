import { dirname, join } from "path/mod.ts";
import { namedProjects, type ProjectLinks, toAdf } from "./adf.ts";
import { resolveConfigPath } from "./config.ts";

export interface ProjectKeys {
  cached(): Promise<ReadonlySet<string>>;
  fetch(): Promise<ReadonlySet<string>>;
  save(keys: ReadonlySet<string>): Promise<void>;
}

export function resolveProjectKeysPath(home?: string): string {
  return join(
    dirname(resolveConfigPath(home)),
    "cache",
    "project-keys.json",
  );
}

export async function readProjectKeys(
  home?: string,
): Promise<ReadonlySet<string>> {
  try {
    const { keys } = JSON.parse(
      await Deno.readTextFile(resolveProjectKeysPath(home)),
    );

    return new Set(keys);
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return new Set();

    throw error;
  }
}

interface ProjectSite {
  baseUrl: string;
  listProjectKeys(): Promise<string[]>;
}

export function projectKeys(jira: ProjectSite, home?: string): ProjectKeys {
  return {
    cached: () => readProjectKeys(home),
    fetch: async () => new Set(await jira.listProjectKeys()),
    save: async (keys) => {
      const path = resolveProjectKeysPath(home);
      const temp = `${path}.${Date.now()}.tmp`;

      await Deno.mkdir(dirname(path), { recursive: true });
      await Deno.writeTextFile(
        temp,
        JSON.stringify({
          fetchedAt: new Date().toISOString(),
          keys: [...keys].sort(),
        }),
      );
      await Deno.rename(temp, path);
    },
  };
}

export async function linksFor(
  markdown: string,
  baseUrl: string,
  keys: ProjectKeys,
): Promise<ProjectLinks | undefined> {
  const named = namedProjects(markdown);

  if (named.size === 0) return undefined;

  const cached = await keys.cached();

  if ([...named].every((project) => cached.has(project))) {
    return { baseUrl, projects: cached };
  }

  const fetched = await keys.fetch();
  await keys.save(fetched);

  return { baseUrl, projects: fetched };
}

export async function toLinkedAdf(
  markdown: string,
  jira: ProjectSite,
): Promise<Record<string, unknown>> {
  return toAdf(
    markdown,
    await linksFor(markdown, jira.baseUrl, projectKeys(jira)),
  );
}
