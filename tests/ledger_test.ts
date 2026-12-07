import { assertEquals, assertRejects } from "testing/asserts.ts";
import { join } from "path/mod.ts";
import {
  closeInterval,
  intervalPath,
  listIntervals,
  openInterval,
  readInterval,
  resolveLedgerPath,
} from "../src/ledger.ts";

const NINE = new Date("2026-12-07T09:00:00.750Z");
const TEN = new Date("2026-12-07T10:00:00.000Z");

async function withLedgerHome(
  test: (home: string) => Promise<void>,
): Promise<void> {
  const home = await Deno.makeTempDir();

  try {
    await test(home);
  } finally {
    await Deno.remove(home, { recursive: true });
  }
}

async function filesIn(directory: string): Promise<string[]> {
  const entries = await Array.fromAsync(Deno.readDir(directory));
  return entries.map((entry) => entry.name).sort();
}

async function writeLedgerFile(
  home: string,
  name: string,
  text: string,
): Promise<void> {
  await Deno.mkdir(resolveLedgerPath(home), { recursive: true });
  await Deno.writeTextFile(join(resolveLedgerPath(home), name), text);
}

Deno.test("the Ledger lives beside the state file", () => {
  assertEquals(resolveLedgerPath("/h"), "/h/.config/ergon/timers");
  assertEquals(
    intervalPath("PCK-1", "/h"),
    "/h/.config/ergon/timers/PCK-1.json",
  );
});

Deno.test("opening an Interval writes one file, started to the whole second", async () => {
  await withLedgerHome(async (home) => {
    const opening = await openInterval("PCK-1", NINE, home);

    const interval = {
      issueKey: "PCK-1",
      startedAt: "2026-12-07T09:00:00.000Z",
    };
    assertEquals(opening, { kind: "opened", interval });
    assertEquals(await filesIn(resolveLedgerPath(home)), ["PCK-1.json"]);
    assertEquals(
      JSON.parse(await Deno.readTextFile(intervalPath("PCK-1", home))),
      interval,
    );
  });
});

Deno.test("opening an open Interval again reports the first and leaves it be", async () => {
  await withLedgerHome(async (home) => {
    await openInterval("PCK-1", NINE, home);
    const before = await Deno.readTextFile(intervalPath("PCK-1", home));

    const opening = await openInterval("PCK-1", TEN, home);

    assertEquals(opening, {
      kind: "alreadyOpen",
      interval: { issueKey: "PCK-1", startedAt: "2026-12-07T09:00:00.000Z" },
    });
    assertEquals(await Deno.readTextFile(intervalPath("PCK-1", home)), before);
    assertEquals(await filesIn(resolveLedgerPath(home)), ["PCK-1.json"]);
  });
});

Deno.test("of two simultaneous opens on one issue, exactly one opens", async () => {
  await withLedgerHome(async (home) => {
    const openings = await Promise.all([
      openInterval("PCK-1", NINE, home),
      openInterval("PCK-1", TEN, home),
    ]);

    assertEquals(
      openings.map((opening) => opening.kind).sort(),
      ["alreadyOpen", "opened"],
    );
    assertEquals(await filesIn(resolveLedgerPath(home)), ["PCK-1.json"]);
  });
});

Deno.test("an Interval on another issue opens beside the first", async () => {
  await withLedgerHome(async (home) => {
    await openInterval("PCK-1", NINE, home);

    const opening = await openInterval("PGR-2", TEN, home);

    assertEquals(opening.kind, "opened");
    assertEquals(await filesIn(resolveLedgerPath(home)), [
      "PCK-1.json",
      "PGR-2.json",
    ]);
  });
});

Deno.test("an Interval opens even where the system temp directory is unusable", async () => {
  await withLedgerHome(async (home) => {
    const tmpdir = Deno.env.get("TMPDIR");
    Deno.env.set("TMPDIR", join(home, "missing"));

    try {
      assertEquals((await openInterval("PCK-1", NINE, home)).kind, "opened");
    } finally {
      if (tmpdir === undefined) Deno.env.delete("TMPDIR");
      else Deno.env.set("TMPDIR", tmpdir);
    }
    assertEquals(await filesIn(resolveLedgerPath(home)), ["PCK-1.json"]);
  });
});

Deno.test("a failure to open is not mistaken for an Interval already open", async () => {
  await withLedgerHome(async (home) => {
    await assertRejects(
      () => openInterval("PCK/1", NINE, home),
      Deno.errors.NotFound,
      "link",
    );
    assertEquals(await filesIn(resolveLedgerPath(home)), []);
  });
});

Deno.test("an open Interval whose file does not parse fails the open, naming the file", async () => {
  await withLedgerHome(async (home) => {
    await writeLedgerFile(home, "PCK-1.json", "{");

    await assertRejects(
      () => openInterval("PCK-1", NINE, home),
      Error,
      `${intervalPath("PCK-1", home)} is not an Interval`,
    );
  });
});

Deno.test("an empty or missing Ledger lists nothing", async () => {
  await withLedgerHome(async (home) => {
    assertEquals(await listIntervals(home), { intervals: [], unreadable: [] });
  });
});

Deno.test("a listing is ordered by start, not by name", async () => {
  await withLedgerHome(async (home) => {
    await openInterval("AAA-1", TEN, home);
    await openInterval("ZZZ-1", NINE, home);
    await writeLedgerFile(
      home,
      "MMM-1.json",
      JSON.stringify({
        issueKey: "MMM-1",
        startedAt: "2026-12-07T10:30:00.000+0100",
      }),
    );

    const { intervals } = await listIntervals(home);

    assertEquals(intervals.map((interval) => interval.issueKey), [
      "ZZZ-1",
      "MMM-1",
      "AAA-1",
    ]);
  });
});

Deno.test("a file that is not an Interval is reported by name, skipped and kept", async () => {
  const notIntervals = {
    "not-json.json": "{",
    "null.json": "null",
    "no-key.json": JSON.stringify({ startedAt: "2026-12-07T09:00:00Z" }),
    "numeric-key.json": JSON.stringify({
      issueKey: 1,
      startedAt: "2026-12-07T09:00:00Z",
    }),
    "numeric-start.json": JSON.stringify({ issueKey: "X-1", startedAt: 123 }),
    "no-date.json": JSON.stringify({ issueKey: "X-1", startedAt: "soon" }),
  };

  for (const [name, text] of Object.entries(notIntervals)) {
    await withLedgerHome(async (home) => {
      await openInterval("PCK-1", NINE, home);
      await writeLedgerFile(home, name, text);

      const listing = await listIntervals(home);

      assertEquals(listing, {
        intervals: [{
          issueKey: "PCK-1",
          startedAt: "2026-12-07T09:00:00.000Z",
        }],
        unreadable: [name],
      }, name);
      assertEquals(
        await filesIn(resolveLedgerPath(home)),
        ["PCK-1.json", name].sort(),
        name,
      );
    });
  }
});

Deno.test("only .json files in the Ledger are Intervals", async () => {
  await withLedgerHome(async (home) => {
    await writeLedgerFile(home, "PCK-1.123.tmp", "{");
    await writeLedgerFile(home, "notes.txt", "hello");

    assertEquals(await listIntervals(home), { intervals: [], unreadable: [] });
  });
});

Deno.test("reading an Interval that is not open answers nothing", async () => {
  await withLedgerHome(async (home) => {
    assertEquals(await readInterval("PCK-1", home), undefined);
  });
});

Deno.test("reading an open Interval answers it", async () => {
  await withLedgerHome(async (home) => {
    await openInterval("PCK-1", NINE, home);

    assertEquals(await readInterval("PCK-1", home), {
      issueKey: "PCK-1",
      startedAt: "2026-12-07T09:00:00.000Z",
    });
  });
});

Deno.test("reading an Interval whose file does not parse names the file", async () => {
  await withLedgerHome(async (home) => {
    await writeLedgerFile(home, "PCK-1.json", "null");

    await assertRejects(
      () => readInterval("PCK-1", home),
      Error,
      `${intervalPath("PCK-1", home)} is not an Interval`,
    );
  });
});

Deno.test("closing an Interval deletes its file and only its file", async () => {
  await withLedgerHome(async (home) => {
    await openInterval("PCK-1", NINE, home);
    await openInterval("PGR-2", TEN, home);

    await closeInterval("PCK-1", home);

    assertEquals(await filesIn(resolveLedgerPath(home)), ["PGR-2.json"]);
  });
});

Deno.test("closing an Interval that is not open succeeds", async () => {
  await withLedgerHome(async (home) => {
    await closeInterval("PCK-1", home);
  });
});

Deno.test("closing fails when the file cannot be deleted", async () => {
  await withLedgerHome(async (home) => {
    await openInterval("PCK-1", NINE, home);
    await Deno.chmod(resolveLedgerPath(home), 0o500);

    try {
      await assertRejects(
        () => closeInterval("PCK-1", home),
        Deno.errors.PermissionDenied,
      );
    } finally {
      await Deno.chmod(resolveLedgerPath(home), 0o700);
    }
  });
});

Deno.test("an unreadable Ledger fails the listing", async () => {
  await withLedgerHome(async (home) => {
    await openInterval("PCK-1", NINE, home);
    await Deno.chmod(resolveLedgerPath(home), 0o000);

    try {
      await assertRejects(
        () => listIntervals(home),
        Deno.errors.PermissionDenied,
      );
    } finally {
      await Deno.chmod(resolveLedgerPath(home), 0o700);
    }
  });
});
