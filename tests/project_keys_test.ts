import { assertEquals, assertRejects } from "testing/asserts.ts";
import { toAdf } from "../src/adf.ts";
import {
  linksFor,
  type ProjectKeys,
  projectKeys,
  readProjectKeys,
  resolveProjectKeysPath,
} from "../src/project_keys.ts";

const SITE = "https://jira.example";

function siteWith(cached: string[], fetched: string[] | Error) {
  const calls: string[] = [];
  const saved: Array<ReadonlySet<string>> = [];
  const keys: ProjectKeys = {
    cached: () => {
      calls.push("cached");
      return Promise.resolve(new Set(cached));
    },
    fetch: () => {
      calls.push("fetch");
      return fetched instanceof Error
        ? Promise.reject(fetched)
        : Promise.resolve(new Set(fetched));
    },
    save: (keys) => {
      calls.push("save");
      saved.push(keys);
      return Promise.resolve();
    },
  };

  return { keys, calls, saved };
}

Deno.test("a draft with no key-shaped token reads nothing", async () => {
  const site = siteWith(["PCK"], ["PCK"]);

  assertEquals(
    await linksFor("Plain prose, `PCK-1` in code.", SITE, site.keys),
    undefined,
  );
  assertEquals(site.calls, []);
});

Deno.test("a project in the cache is linked without asking Jira", async () => {
  const site = siteWith(["PCK", "PGR"], new Error("not asked"));

  assertEquals(await linksFor("See PCK-1 and PGR-2.", SITE, site.keys), {
    baseUrl: SITE,
    projects: new Set(["PCK", "PGR"]),
  });
  assertEquals(site.calls, ["cached"]);
});

Deno.test("a miss fetches the project list once, and saves it", async () => {
  const site = siteWith(["PCK"], ["PCK", "QA"]);

  assertEquals(await linksFor("See PCK-1, QA-2 and QA-3.", SITE, site.keys), {
    baseUrl: SITE,
    projects: new Set(["PCK", "QA"]),
  });
  assertEquals(site.calls, ["cached", "fetch", "save"]);
  assertEquals(site.saved, [new Set(["PCK", "QA"])]);
});

Deno.test("a project the site does not have stays bare after the fetch", async () => {
  const site = siteWith([], ["PCK"]);
  const links = await linksFor("GPT-4 beats PCK-1", SITE, site.keys);

  assertEquals(
    toAdf("GPT-4 beats PCK-1", links).content,
    toAdf("GPT-4 beats [PCK-1](https://jira.example/browse/PCK-1)").content,
  );
});

Deno.test("a failed fetch fails, and leaves the cache alone", async () => {
  const site = siteWith([], new Error("Jira API request failed (503)"));

  await assertRejects(
    () => linksFor("See QA-2.", SITE, site.keys),
    Error,
    "Jira API request failed (503)",
  );
  assertEquals(site.calls, ["cached", "fetch"]);
});

Deno.test("the cache is empty before the first fetch, and reads back what was saved", async () => {
  const home = await Deno.makeTempDir();

  try {
    assertEquals(await readProjectKeys(home), new Set());

    const jira = {
      baseUrl: SITE,
      listProjectKeys: () => Promise.resolve(["PGR", "PCK"]),
    };
    const keys = projectKeys(jira, home);
    await keys.save(await keys.fetch());

    const written = JSON.parse(
      await Deno.readTextFile(resolveProjectKeysPath(home)),
    );
    assertEquals(written.keys, ["PCK", "PGR"]);
    assertEquals(Number.isNaN(Date.parse(written.fetchedAt)), false);
    assertEquals(await keys.cached(), new Set(["PCK", "PGR"]));
    assertEquals(
      resolveProjectKeysPath(home),
      `${home}/.config/ergon/cache/project-keys.json`,
    );
    assertEquals(
      (await Array.fromAsync(Deno.readDir(`${home}/.config/ergon/cache`)))
        .map((entry) => entry.name),
      ["project-keys.json"],
    );
  } finally {
    await Deno.remove(home, { recursive: true });
  }
});

Deno.test("a cache that cannot be read is an error, not an empty site", async () => {
  const home = await Deno.makeTempDir();

  try {
    await Deno.mkdir(resolveProjectKeysPath(home), { recursive: true });

    await assertRejects(() => readProjectKeys(home));
  } finally {
    await Deno.remove(home, { recursive: true });
  }
});
