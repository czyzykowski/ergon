import { assert, assertEquals } from "testing/asserts.ts";
import { join } from "path/mod.ts";
import { listIntervals, resolveLedgerPath } from "../src/ledger.ts";
import { saveState } from "../src/state.ts";
import { type Run, spawnErgon, withTestHome } from "./run_ergon.ts";

/**
 * ergon as a script would see it: output captured, not a terminal, and
 * NO_COLOR unset so nothing but ergon itself can be suppressing colour.
 */
async function runErgon(...args: string[]): Promise<Run> {
  return await runErgonWith({}, ...args);
}

/** As `runErgon`, with `overrides` laid over the inherited environment. */
async function runErgonWith(
  overrides: Record<string, string>,
  ...args: string[]
): Promise<Run> {
  return await spawnErgon(overrides, args);
}

/** As `runErgonWith`, with `input` piped to stdin and the pipe then closed. */
async function runErgonPiping(
  overrides: Record<string, string>,
  input: string,
  ...args: string[]
): Promise<Run> {
  return await spawnErgon(overrides, args, input);
}

Deno.test("a usage error prints its message alone on stderr", async () => {
  const run = await runErgon("attachments", "X-1", "--download");

  assertEquals(run, {
    code: 1,
    stdout: "",
    stderr: 'Missing value for option "--download".\n',
  });
});

Deno.test("help is plain text on stdout", async () => {
  const run = await runErgon("--help");

  assertEquals(run.code, 0);
  assert(run.stdout.includes("Usage:"), run.stdout);
  assert(!run.stdout.includes("\x1b"), JSON.stringify(run.stdout));
});

Deno.test("an unknown command is a usage error like any other", async () => {
  const run = await runErgon("bogus");

  assertEquals(run.code, 1);
  assertEquals(run.stdout, "");
  assert(run.stderr.startsWith('Unknown command "bogus".'), run.stderr);
  assertEquals(run.stderr.split("\n").length, 2, run.stderr);
});

Deno.test("--version is plain text on stdout, and -V the bare number", async () => {
  assertEquals(await runErgon("--version"), {
    code: 0,
    stdout: "ergon 0.1.0\n",
    stderr: "",
  });
  assertEquals(await runErgon("-V"), {
    code: 0,
    stdout: "0.1.0\n",
    stderr: "",
  });
});

Deno.test("search refuses a project ergon is not configured for", async () => {
  // Jira would answer an unknown key with no issues, so the refusal is the
  // only thing telling a typo apart from "nothing matched". The base URL goes
  // nowhere, so a refusal that came too late would fail differently.
  await withTestHome(async (env) => {
    const run = await runErgonWith(env, "search", "login", "--project", "PGR");

    assertEquals(run.code, 1);
    assertEquals(run.stdout, "");
    assert(
      run.stderr.startsWith("No configuration for project PGR."),
      run.stderr,
    );
  });
});

// Without a terminal a run is Non-interactive unasked, so each of these
// completing at all is the proof that it no longer waits on a prompt.

Deno.test("new without a terminal names --project when none resolves", async () => {
  await withTestHome(async (env) => {
    const run = await runErgonWith(env, "new", "A summary");

    assertEquals(run, {
      code: 1,
      stdout: "",
      stderr: "Project key is required; pass --project.\n",
    });
  });
});

Deno.test("new without a terminal ignores the remembered project", async () => {
  // PCK is declared, so the remembered project would get as far as Jira and
  // fail differently; naming --project proves it was never picked up.
  await withTestHome(async (env) => {
    await saveState({ lastProject: "PCK" }, env.HOME);

    const run = await runErgonWith(env, "new", "--summary", "x");

    assertEquals(run, {
      code: 1,
      stdout: "",
      stderr: "Project key is required; pass --project.\n",
    });
  });
});

Deno.test("new without a terminal names --summary when none is given", async () => {
  await withTestHome(async (env) => {
    const run = await runErgonWith(env, "new", "--project", "PCK");

    assertEquals(run, {
      code: 1,
      stdout: "",
      stderr: "Summary is required; pass --summary.\n",
    });
  });
});

/**
 * Runs `test` in a test home whose `$EDITOR` and `$VISUAL` would succeed and
 * leave `marker` behind, so a marker still absent afterwards proves the editor
 * never ran.
 */
async function withWillingEditor(
  test: (env: Record<string, string>, marker: string) => Promise<void>,
): Promise<void> {
  await withTestHome(async (env) => {
    const marker = `${env.HOME}/editor-ran`;
    const editor = `touch ${marker}`;

    await test({ ...env, EDITOR: editor, VISUAL: editor }, marker);
  });
}

async function exists(path: string): Promise<boolean> {
  try {
    await Deno.stat(path);
    return true;
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return false;
    throw error;
  }
}

Deno.test("edit without a terminal names the field flags instead of opening the editor", async () => {
  await withWillingEditor(async (env, marker) => {
    const run = await runErgonWith(env, "edit", "X-1");

    assertEquals(run, {
      code: 1,
      stdout: "",
      stderr:
        "A field to edit is required; pass --summary, --description, --due, --sprint or --assignee.\n",
    });
    assertEquals(await exists(marker), false);
  });
});

Deno.test("comment without a terminal names --body instead of opening the editor", async () => {
  for (const args of [["X-1"], ["X-1", "--id", "10001"]]) {
    await withWillingEditor(async (env, marker) => {
      const run = await runErgonWith(env, "comment", ...args);

      assertEquals(run, {
        code: 1,
        stdout: "",
        stderr: "A comment body is required; pass --body.\n",
      }, args.join(" "));
      assertEquals(await exists(marker), false, args.join(" "));
    });
  }
});

Deno.test("edit refuses an empty pipe instead of clearing the Description", async () => {
  // Jira goes nowhere, so a run that got as far as fetching or writing the
  // issue would fail with a connection error instead.
  await withTestHome(async (env) => {
    const run = await runErgonPiping(
      env,
      "",
      "edit",
      "X-1",
      "--description",
      "-",
    );

    assertEquals(run, {
      code: 1,
      stdout: "",
      stderr: "Nothing arrived on stdin; a Description needs text.\n",
    });
  });
});

Deno.test("comment refuses an empty pipe before calling Jira, saying it was a pipe", async () => {
  for (const args of [["X-1"], ["X-1", "--id", "10001"]]) {
    await withTestHome(async (env) => {
      const run = await runErgonPiping(
        env,
        "",
        "comment",
        ...args,
        "--body",
        "-",
      );

      assertEquals(run, {
        code: 1,
        stdout: "",
        stderr: "Nothing arrived on stdin; a Comment needs text.\n",
      }, args.join(" "));
    });
  }
});

Deno.test("move without a terminal names --to before calling Jira", async () => {
  // Jira goes nowhere, so a refusal that came after fetching the transitions
  // would fail with a connection error instead.
  await withTestHome(async (env) => {
    const run = await runErgonWith(env, "move", "X-1");

    assertEquals(run, {
      code: 1,
      stdout: "",
      stderr: "Target status is required; pass --to.\n",
    });
  });
});

Deno.test("move with an unknown --to lists the available transitions", async () => {
  await using jira = Deno.serve(
    { hostname: "127.0.0.1", port: 0, onListen: () => {} },
    () =>
      Response.json({
        transitions: [
          { id: "11", name: "In Progress" },
          { id: "21", name: "Done" },
        ],
      }),
  );

  await withTestHome(async (env) => {
    const run = await runErgonWith(env, "move", "X-1", "--to", "Shipped");

    assertEquals(run, {
      code: 1,
      stdout: "",
      stderr:
        "No transition found for 'Shipped'. Available: In Progress, Done\n",
    });
  }, `http://127.0.0.1:${jira.addr.port}`);
});

Deno.test("menu without a terminal refuses to start", async () => {
  await withTestHome(async (env) => {
    assertEquals(await runErgonWith(env, "menu"), {
      code: 1,
      stdout: "",
      stderr: "ergon menu needs a terminal.\n",
    });
  });
});

const WARSAW = { TZ: "Europe/Warsaw" };
const MONDAY_LAST_WEEK = "2026-11-30T15:38:00.000Z";

async function writeInterval(
  home: string,
  issueKey: string,
  startedAt: string,
): Promise<void> {
  await Deno.mkdir(resolveLedgerPath(home), { recursive: true });
  await Deno.writeTextFile(
    join(resolveLedgerPath(home), `${issueKey}.json`),
    JSON.stringify({ issueKey, startedAt }),
  );
}

async function openKeys(home: string): Promise<string[]> {
  const { intervals } = await listIntervals(home);
  return intervals.map((interval) => interval.issueKey);
}

Deno.test("start without a terminal names the key instead of using the last issue", async () => {
  await withTestHome(async (env) => {
    await saveState({ lastIssueKey: "PCK-1" }, env.HOME);

    const run = await runErgonWith(env, "start");

    assertEquals(run, {
      code: 1,
      stdout: "",
      stderr: "An issue key is required; pass it to start.\n",
    });
    assertEquals(await openKeys(env.HOME ?? ""), []);
  });
});

Deno.test("start opens nothing when Jira cannot confirm the issue", async () => {
  await withTestHome(async (env) => {
    const run = await runErgonWith(env, "start", "PCK-1");

    assertEquals(run.code, 1);
    assertEquals(run.stdout, "");
    assertEquals(await openKeys(env.HOME ?? ""), []);
  });
});

Deno.test("stop with nothing running says so and succeeds", async () => {
  await withTestHome(async (env) => {
    for (const args of [["stop"], ["stop", "--all"]]) {
      assertEquals(await runErgonWith(env, ...args), {
        code: 0,
        stdout: "not running\n",
        stderr: "",
      }, args.join(" "));
    }
  });
});

Deno.test("stop reads a key typed in lower case as the upper-case issue key", async () => {
  await withTestHome(async (env) => {
    assertEquals(await runErgonWith(env, "stop", "pck-9"), {
      code: 0,
      stdout: "PCK-9 not running\n",
      stderr: "",
    });
  });
});

Deno.test("stop of a key that is not running says so and succeeds", async () => {
  await withTestHome(async (env) => {
    await writeInterval(env.HOME ?? "", "PCK-1", new Date().toISOString());

    assertEquals(await runErgonWith(env, "stop", "PCK-9"), {
      code: 0,
      stdout: "PCK-9 not running\n",
      stderr: "",
    });
    assertEquals(await openKeys(env.HOME ?? ""), ["PCK-1"]);
  });
});

Deno.test("a keyless stop without a terminal refuses and lists what is running", async () => {
  await withTestHome(async (env) => {
    await writeInterval(env.HOME ?? "", "PCK-1", "2026-12-07T08:14:00.000Z");

    const run = await runErgonWith({ ...env, ...WARSAW }, "stop");

    assertEquals(run.code, 1);
    assertEquals(run.stdout, "");
    assert(
      run.stderr.startsWith(
        "Name the Interval to stop: pass its issue key, or --all. Running:\n" +
          "  PCK-1 since ",
      ),
      run.stderr,
    );
    assertEquals(await openKeys(env.HOME ?? ""), ["PCK-1"]);
  });
});

Deno.test("a stale Interval is not stopped without --at, and Jira is never asked", async () => {
  await withTestHome(async (env) => {
    await writeInterval(env.HOME ?? "", "PCK-1", MONDAY_LAST_WEEK);

    const run = await runErgonWith({ ...env, ...WARSAW }, "stop", "PCK-1");

    assertEquals(run, {
      code: 1,
      stdout: "",
      stderr:
        "warning: PCK-1 has been running since Mon 16:38; stop it with --at HH:MM\n" +
        "PCK-1 has been running since Mon 16:38; pass --at HH:MM to say when it stopped\n",
    });
    assertEquals(await openKeys(env.HOME ?? ""), ["PCK-1"]);
  });
});

Deno.test("stop --all refuses a key or --at alongside it", async () => {
  await withTestHome(async (env) => {
    await writeInterval(env.HOME ?? "", "PCK-1", new Date().toISOString());

    assertEquals(await runErgonWith(env, "stop", "PCK-1", "--all"), {
      code: 1,
      stdout: "",
      stderr: "Pass an issue key or --all, not both.\n",
    });
    assertEquals(await runErgonWith(env, "stop", "--all", "--at", "17:00"), {
      code: 1,
      stdout: "",
      stderr: "--at needs an issue key; it cannot apply to --all.\n",
    });
    assertEquals(await openKeys(env.HOME ?? ""), ["PCK-1"]);
  });
});

Deno.test("every command warns on stderr of an Interval opened before today", async () => {
  await withTestHome(async (env) => {
    await writeInterval(env.HOME ?? "", "PCK-1", MONDAY_LAST_WEEK);

    assertEquals(await runErgonWith({ ...env, ...WARSAW }, "stop", "PCK-9"), {
      code: 0,
      stdout: "PCK-9 not running\n",
      stderr:
        "warning: PCK-1 has been running since Mon 16:38; stop it with --at HH:MM\n",
    });
  });
});

Deno.test("a failing command still warns, ahead of its own error", async () => {
  await withTestHome(async (env) => {
    await writeInterval(env.HOME ?? "", "PCK-1", MONDAY_LAST_WEEK);

    assertEquals(await runErgonWith({ ...env, ...WARSAW }, "menu"), {
      code: 1,
      stdout: "",
      stderr:
        "warning: PCK-1 has been running since Mon 16:38; stop it with --at HH:MM\n" +
        "ergon menu needs a terminal.\n",
    });
  });
});

Deno.test("a usage error is not followed by the Ledger's warnings", async () => {
  await withTestHome(async (env) => {
    await writeInterval(env.HOME ?? "", "PCK-1", MONDAY_LAST_WEEK);

    assertEquals(await runErgonWith(env, "stop", "--at"), {
      code: 1,
      stdout: "",
      stderr: 'Missing value for option "--at".\n',
    });
  });
});

Deno.test("an unreadable Ledger is a warning, not a failure", async () => {
  await withTestHome(async (env) => {
    await writeInterval(env.HOME ?? "", "PCK-1", MONDAY_LAST_WEEK);
    await Deno.chmod(resolveLedgerPath(env.HOME ?? ""), 0o000);

    try {
      const run = await runErgonWith(env, "menu");

      assertEquals(run.code, 1);
      assertEquals(run.stdout, "");
      assert(
        run.stderr.startsWith(
          `warning: cannot read the Ledger at ${
            resolveLedgerPath(env.HOME ?? "")
          }: `,
        ),
        run.stderr,
      );
      assert(run.stderr.endsWith("\nergon menu needs a terminal.\n"));
    } finally {
      await Deno.chmod(resolveLedgerPath(env.HOME ?? ""), 0o700);
    }
  });
});
