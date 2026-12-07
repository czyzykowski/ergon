import { assertEquals } from "testing/asserts.ts";
import { renderStatus, statusOutput } from "../src/commands/status/mod.ts";

const NOW = new Date(2026, 11, 7, 10, 26, 0);
const NINE_FOURTEEN = new Date(2026, 11, 7, 9, 14, 0).toISOString();
const FRIDAY = new Date(2026, 11, 4, 16, 38, 0).toISOString();

Deno.test("status with nothing open has an empty intervals array", () => {
  const output = statusOutput([], new Map(), 5400, NOW);

  assertEquals(JSON.parse(JSON.stringify(output)), {
    intervals: [],
    todaySeconds: 5400,
    todayFormatted: "1h 30m",
  });
  assertEquals(renderStatus(output, NOW), "Timer: none\nToday: 1h 30m");
});

Deno.test("status lists every open Interval with its summary and elapsed time", () => {
  const output = statusOutput(
    [
      { issueKey: "PGR-2", startedAt: FRIDAY },
      { issueKey: "PCK-1", startedAt: NINE_FOURTEEN },
    ],
    new Map([["PCK-1", "Fix the bug"], ["PGR-2", "Plan the sprint "]]),
    0,
    NOW,
  );

  assertEquals(JSON.parse(JSON.stringify(output)), {
    intervals: [
      {
        issueKey: "PGR-2",
        summary: "Plan the sprint ",
        startedAt: FRIDAY,
        elapsedSeconds: (NOW.getTime() - Date.parse(FRIDAY)) / 1000,
      },
      {
        issueKey: "PCK-1",
        summary: "Fix the bug",
        startedAt: NINE_FOURTEEN,
        elapsedSeconds: 4320,
      },
    ],
    todaySeconds: 0,
    todayFormatted: "0s",
  });
  assertEquals(
    renderStatus(output, NOW),
    [
      "PGR-2 Plan the sprint — 65h 48m (since Fri 16:38)",
      "PCK-1 Fix the bug — 1h 12m",
      "Today: 0s",
    ].join("\n"),
  );
});

Deno.test("an Interval whose summary Jira did not give is listed by key alone", () => {
  const output = statusOutput(
    [{ issueKey: "PCK-1", startedAt: NINE_FOURTEEN }],
    new Map(),
    0,
    NOW,
  );

  assertEquals(output.intervals[0]?.summary, "");
  assertEquals(renderStatus(output, NOW), "PCK-1 — 1h 12m\nToday: 0s");
});
