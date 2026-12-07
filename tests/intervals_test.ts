import { assertEquals, assertMatch, assertNotEquals } from "testing/asserts.ts";
import { join } from "path/mod.ts";
import type {
  JiraWorklogEntry,
  JiraWorklogResponse,
  StartedWindow,
  WorklogInput,
} from "../src/api/jira.ts";
import {
  elapsedSeconds,
  findPostedWorklog,
  type IntervalCloser,
  type IntervalJira,
  isStale,
  ledgerWarnings,
  reportStop,
  resolveEnd,
  runningSince,
  stopInterval,
  stopIntervals,
} from "../src/intervals.ts";
import {
  closeInterval,
  type Interval,
  intervalPath,
  listIntervals,
  openInterval,
  resolveLedgerPath,
} from "../src/ledger.ts";

const ME = "557058:me";
const SOMEONE_ELSE = "557058:them";

const MONDAY_NINE = new Date(2026, 11, 7, 9, 0, 0);
const MONDAY_TEN_TWENTY = new Date(2026, 11, 7, 10, 20, 0);
const FRIDAY_FOUR_THIRTY_EIGHT = new Date(2026, 11, 4, 16, 38, 0);

const FRESH: Interval = {
  issueKey: "PCK-1",
  startedAt: MONDAY_NINE.toISOString(),
};
const STALE: Interval = {
  issueKey: "PGR-2",
  startedAt: FRIDAY_FOUR_THIRTY_EIGHT.toISOString(),
};

type Failing = "myself" | "worklogs" | "post";

class FakeJira implements IntervalJira {
  readonly calls: string[] = [];
  readonly windows: StartedWindow[] = [];
  readonly posted: WorklogInput[] = [];

  private readonly worklogs: JiraWorklogEntry[];
  private readonly failing?: Failing;

  constructor(
    { worklogs = [], failing }: {
      worklogs?: JiraWorklogEntry[];
      failing?: Failing;
    } = {},
  ) {
    this.worklogs = worklogs;
    this.failing = failing;
  }

  getMyAccountId(): Promise<string> {
    this.calls.push("myself");
    if (this.failing === "myself") return Promise.reject(new Error("401"));
    return Promise.resolve(ME);
  }

  listIssueWorklogs(
    issueKey: string,
    started: StartedWindow,
  ): Promise<JiraWorklogEntry[]> {
    this.calls.push(`worklogs ${issueKey}`);
    this.windows.push(started);
    if (this.failing === "worklogs") {
      return Promise.reject(new Error("Jira API request failed (503)"));
    }
    return Promise.resolve(this.worklogs);
  }

  addWorklog(input: WorklogInput): Promise<JiraWorklogResponse> {
    this.calls.push(`post ${input.issueKey}`);
    if (this.failing === "post") {
      return Promise.reject(new Error("Jira API request failed (500)"));
    }
    this.posted.push(input);
    return Promise.resolve({
      id: `9${this.posted.length}`,
      started: input.startedAt ?? "",
      timeSpentSeconds: input.timeSpentSeconds,
    });
  }
}

async function withLedger(
  intervals: readonly Interval[],
  test: (home: string, ledger: IntervalCloser) => Promise<void>,
): Promise<void> {
  const home = await Deno.makeTempDir();

  try {
    for (const interval of intervals) {
      await openInterval(interval.issueKey, new Date(interval.startedAt), home);
    }
    await test(home, {
      closeInterval: (issueKey) => closeInterval(issueKey, home),
      intervalPath: (issueKey) => intervalPath(issueKey, home),
    });
  } finally {
    await Deno.chmod(resolveLedgerPath(home), 0o700).catch(() => {});
    await Deno.remove(home, { recursive: true });
  }
}

async function openKeys(home: string): Promise<string[]> {
  const { intervals } = await listIntervals(home);
  return intervals.map((interval) => interval.issueKey);
}

function mine(id: string, started: string): JiraWorklogEntry {
  return { id, started, author: { accountId: ME }, timeSpentSeconds: 4800 };
}

Deno.test("an Interval opened today is not stale; one opened before today is", () => {
  assertEquals(isStale(FRESH, MONDAY_TEN_TWENTY), false);
  assertEquals(isStale(STALE, MONDAY_TEN_TWENTY), true);
  assertEquals(
    isStale(FRESH, new Date(2026, 11, 7, 23, 59, 59)),
    false,
  );
  assertEquals(isStale(FRESH, new Date(2026, 11, 8, 0, 0, 0)), true);
});

Deno.test("running since reads as a time today, and with its weekday before", () => {
  assertEquals(runningSince(FRESH, MONDAY_TEN_TWENTY), "09:00");
  assertEquals(runningSince(STALE, MONDAY_TEN_TWENTY), "Fri 16:38");
});

Deno.test("elapsed time is in whole seconds", () => {
  assertEquals(
    elapsedSeconds(FRESH, new Date(MONDAY_NINE.getTime() + 61_999)),
    61,
  );
});

Deno.test("with no --at, a fresh Interval ends now", () => {
  assertEquals(resolveEnd(FRESH, MONDAY_TEN_TWENTY), {
    kind: "end",
    end: MONDAY_TEN_TWENTY,
  });
});

Deno.test("a stale Interval without --at is refused, naming its start and the flag", () => {
  assertEquals(resolveEnd(STALE, MONDAY_TEN_TWENTY), {
    kind: "refused",
    reason:
      "PGR-2 has been running since Fri 16:38; pass --at HH:MM to say when it stopped",
  });
});

Deno.test("--at resolves on the Interval's own start date", () => {
  assertEquals(resolveEnd(STALE, MONDAY_TEN_TWENTY, "17:45"), {
    kind: "end",
    end: new Date(2026, 11, 4, 17, 45, 0),
  });
  assertEquals(resolveEnd(FRESH, MONDAY_TEN_TWENTY, "09:30"), {
    kind: "end",
    end: new Date(2026, 11, 7, 9, 30, 0),
  });
});

Deno.test("--at not after the start is refused", () => {
  for (const at of ["08:59", "09:00"]) {
    assertEquals(resolveEnd(FRESH, MONDAY_TEN_TWENTY, at), {
      kind: "refused",
      reason: `--at ${at} is not after PCK-1 started, at 09:00`,
    }, at);
  }
});

Deno.test("--at in the future is refused, and now itself is not the future", () => {
  assertEquals(resolveEnd(FRESH, MONDAY_TEN_TWENTY, "10:21"), {
    kind: "refused",
    reason: "--at 10:21 is in the future",
  });
  assertEquals(resolveEnd(FRESH, MONDAY_TEN_TWENTY, "10:20"), {
    kind: "end",
    end: MONDAY_TEN_TWENTY,
  });
});

Deno.test("--at that is not HH:MM is refused", () => {
  for (const at of ["9:30", "24:00", "09:60", "0930", "09:30x", "x09:30"]) {
    assertEquals(resolveEnd(FRESH, MONDAY_TEN_TWENTY, at), {
      kind: "refused",
      reason: `--at ${at} is not a time; give it as HH:MM`,
    }, at);
  }
  for (const at of ["00:00", "19:59", "23:59"]) {
    assertNotEquals(resolveEnd(STALE, MONDAY_TEN_TWENTY, at), {
      kind: "refused",
      reason: `--at ${at} is not a time; give it as HH:MM`,
    }, at);
  }
});

Deno.test("a Worklog started at the same instant in another offset matches", () => {
  const interval = { issueKey: "PCK-1", startedAt: "2026-12-07T08:00:00.000Z" };

  for (
    const started of [
      "2026-12-07T09:00:00.000+0100",
      "2026-12-07T04:00:00.000-0400",
    ]
  ) {
    assertEquals(
      findPostedWorklog([mine("1", started)], ME, interval)?.id,
      "1",
      started,
    );
  }
});

Deno.test("a Worklog within the same second matches, and one 59 s apart does not", () => {
  const interval = { issueKey: "PCK-1", startedAt: "2026-12-07T08:00:00.000Z" };

  assertEquals(
    findPostedWorklog(
      [mine("1", "2026-12-07T09:00:00.999+0100")],
      ME,
      interval,
    )?.id,
    "1",
  );
  assertEquals(
    findPostedWorklog(
      [mine("2", "2026-12-07T09:00:59.000+0100")],
      ME,
      interval,
    ),
    undefined,
  );
});

Deno.test("another author's Worklog, or one whose author is hidden, does not match", () => {
  const interval = { issueKey: "PCK-1", startedAt: "2026-12-07T08:00:00.000Z" };
  const started = "2026-12-07T08:00:00.000Z";

  assertEquals(
    findPostedWorklog(
      [
        { id: "1", started, author: { accountId: SOMEONE_ELSE } },
        { id: "2", started },
      ],
      ME,
      interval,
    ),
    undefined,
  );
});

Deno.test("a stop posts the Interval from its start, then deletes it", async () => {
  await withLedger([FRESH, STALE], async (home, ledger) => {
    const jira = new FakeJira();

    const outcome = await stopInterval(
      FRESH,
      MONDAY_TEN_TWENTY,
      jira,
      ledger,
    );

    assertEquals(outcome, { kind: "logged", worklogId: "91", seconds: 4800 });
    assertEquals(jira.windows, [{
      startedAfter: MONDAY_NINE.getTime() - 60_000,
      startedBefore: MONDAY_NINE.getTime() + 60_000,
    }]);
    assertEquals(jira.posted.length, 1);
    const [post] = jira.posted;
    assertEquals(post?.issueKey, "PCK-1");
    assertEquals(post?.timeSpentSeconds, 4800);
    assertEquals(post?.comment, undefined);
    assertMatch(post?.startedAt ?? "", /T09:00:00\.000[+-]\d{4}$/);
    assertEquals(Date.parse(post?.startedAt ?? ""), MONDAY_NINE.getTime());
    assertEquals(await openKeys(home), ["PGR-2"]);
  });
});

Deno.test("a stop whose check fails keeps the Interval and posts nothing", async () => {
  for (const failing of ["myself", "worklogs"] as const) {
    await withLedger([FRESH], async (home, ledger) => {
      const jira = new FakeJira({ failing });

      const outcome = await stopInterval(
        FRESH,
        MONDAY_TEN_TWENTY,
        jira,
        ledger,
      );

      assertEquals(outcome.kind, "failed", failing);
      assertEquals(jira.posted, [], failing);
      assertEquals(await openKeys(home), ["PCK-1"], failing);
    });
  }
});

Deno.test("a stop whose post fails keeps the Interval and says why", async () => {
  await withLedger([FRESH], async (home, ledger) => {
    const outcome = await stopInterval(
      FRESH,
      MONDAY_TEN_TWENTY,
      new FakeJira({ failing: "post" }),
      ledger,
    );

    assertEquals(outcome, {
      kind: "failed",
      error: "Jira API request failed (500)",
    });
    assertEquals(await openKeys(home), ["PCK-1"]);
    assertEquals(reportStop("PCK-1", outcome), {
      line: "PCK-1 is still running: Jira API request failed (500)",
      stayedOpen: true,
    });
  });
});

Deno.test("a failure that is not an Error is still reported", async () => {
  await withLedger([FRESH], async (_home, ledger) => {
    const jira = new FakeJira();
    jira.getMyAccountId = () => Promise.reject("offline");

    assertEquals(
      await stopInterval(FRESH, MONDAY_TEN_TWENTY, jira, ledger),
      { kind: "failed", error: "offline" },
    );
  });
});

Deno.test("a stop whose delete fails still reports the Worklog, and the file", async () => {
  await withLedger([FRESH], async (home, ledger) => {
    await Deno.chmod(resolveLedgerPath(home), 0o500);

    const outcome = await stopInterval(
      FRESH,
      MONDAY_TEN_TWENTY,
      new FakeJira(),
      ledger,
    );

    const path = intervalPath("PCK-1", home);
    assertEquals(outcome, { kind: "loggedButFileKept", worklogId: "91", path });
    assertEquals(reportStop("PCK-1", outcome), {
      line: "PCK-1 was logged (91)",
      warning: `warning: could not delete ${path}; ` +
        "the next stop of PCK-1 finds the Worklog and only deletes it",
      stayedOpen: false,
    });
  });
});

Deno.test("a stop that finds its Worklog already posted only deletes", async () => {
  await withLedger([FRESH], async (home, ledger) => {
    const jira = new FakeJira({
      worklogs: [mine("45188", formatOffset(MONDAY_NINE))],
    });

    const outcome = await stopInterval(
      FRESH,
      MONDAY_TEN_TWENTY,
      jira,
      ledger,
    );

    assertEquals(outcome, { kind: "alreadyLogged", worklogId: "45188" });
    assertEquals(jira.posted, []);
    assertEquals(await openKeys(home), []);
    assertEquals(reportStop("PCK-1", outcome), {
      line: "PCK-1 was already logged (45188)",
      stayedOpen: false,
    });
  });
});

Deno.test("an Interval under a minute is discarded without asking Jira", async () => {
  await withLedger([FRESH], async (home, ledger) => {
    const jira = new FakeJira();

    const outcome = await stopInterval(
      FRESH,
      new Date(MONDAY_NINE.getTime() + 59_999),
      jira,
      ledger,
    );

    assertEquals(outcome, { kind: "discarded" });
    assertEquals(jira.calls, []);
    assertEquals(await openKeys(home), []);
    assertEquals(reportStop("PCK-1", outcome), {
      line: "PCK-1 ran under a minute; not logged",
      stayedOpen: false,
    });
  });
});

Deno.test("an Interval of exactly a minute is logged", async () => {
  await withLedger([FRESH], async (_home, ledger) => {
    const outcome = await stopInterval(
      FRESH,
      new Date(MONDAY_NINE.getTime() + 60_000),
      new FakeJira(),
      ledger,
    );

    assertEquals(outcome, { kind: "logged", worklogId: "91", seconds: 60 });
    assertEquals(reportStop("PCK-1", outcome), {
      line: "Logged 1m on PCK-1 (91)",
      stayedOpen: false,
    });
  });
});

Deno.test("a discard whose delete fails keeps the Interval open", async () => {
  await withLedger([FRESH], async (home, ledger) => {
    await Deno.chmod(resolveLedgerPath(home), 0o500);

    const outcome = await stopInterval(
      FRESH,
      MONDAY_NINE,
      new FakeJira(),
      ledger,
    );

    assertEquals(outcome.kind, "failed");
    assertEquals(reportStop("PCK-1", outcome).stayedOpen, true);
  });
});

Deno.test("stopping several posts the fresh ones and keeps the stale one open", async () => {
  await withLedger([STALE, FRESH], async (home, ledger) => {
    const jira = new FakeJira();

    const reports = await stopIntervals(
      [STALE, FRESH],
      MONDAY_TEN_TWENTY,
      undefined,
      jira,
      ledger,
    );

    assertEquals(reports, [
      {
        line:
          "PGR-2 has been running since Fri 16:38; pass --at HH:MM to say when it stopped",
        stayedOpen: true,
      },
      { line: "Logged 1h 20m on PCK-1 (91)", stayedOpen: false },
    ]);
    assertEquals(jira.calls, ["myself", "worklogs PCK-1", "post PCK-1"]);
    assertEquals(await openKeys(home), ["PGR-2"]);
  });
});

Deno.test("a stale Interval given --at is posted up to that time", async () => {
  await withLedger([STALE], async (home, ledger) => {
    const jira = new FakeJira();

    const reports = await stopIntervals(
      [STALE],
      MONDAY_TEN_TWENTY,
      "17:45",
      jira,
      ledger,
    );

    assertEquals(reports, [
      { line: "Logged 1h 7m on PGR-2 (91)", stayedOpen: false },
    ]);
    assertEquals(await openKeys(home), []);
  });
});

Deno.test("the Ledger warns of each stale Interval and each file it skipped", async () => {
  await withLedger([FRESH, STALE], async (home) => {
    await Deno.writeTextFile(join(resolveLedgerPath(home), "OLD-1.json"), "{");

    assertEquals(await ledgerWarnings(MONDAY_TEN_TWENTY, home), [
      `warning: ${
        join(resolveLedgerPath(home), "OLD-1.json")
      } is not an Interval; skipped`,
      "warning: PGR-2 has been running since Fri 16:38; stop it with --at HH:MM",
    ]);
  });
});

Deno.test("a missing Ledger warns of nothing", async () => {
  await withLedger([], async (home) => {
    assertEquals(await ledgerWarnings(MONDAY_TEN_TWENTY, home), []);
  });
});

Deno.test("an unreadable Ledger is one warning, not a failure", async () => {
  await withLedger([FRESH], async (home) => {
    await Deno.chmod(resolveLedgerPath(home), 0o000);

    const warnings = await ledgerWarnings(MONDAY_TEN_TWENTY, home);

    assertEquals(warnings.length, 1);
    assertMatch(
      warnings[0] ?? "",
      new RegExp(
        `^warning: cannot read the Ledger at ${resolveLedgerPath(home)}: .+`,
      ),
    );
  });
});

function formatOffset(instant: Date): string {
  const shifted = new Date(instant.getTime() + 2 * 3600_000);
  return `${shifted.toISOString().slice(0, 19)}.000+0200`;
}
