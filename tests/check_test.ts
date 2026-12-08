import { assertEquals } from "testing/asserts.ts";
import {
  checkDraft,
  type Finding,
  type SuspectRule,
  waiveExisting,
} from "../src/check.ts";

function findingsOf(
  markdown: string,
  allow: SuspectRule[] = [],
): Finding[] {
  return checkDraft({ markdown, allow: new Set(allow) });
}

function where(markdown: string): string[] {
  return findingsOf(markdown).map((finding) =>
    `${finding.line}:${finding.col} ${finding.rule} ${finding.match}`
  );
}

Deno.test("a clean draft has no Findings", () => {
  assertEquals(
    findingsOf(
      "# Plan\n\nShip `{{var}}` in **bold** and a [link](https://x).\n",
    ),
    [],
  );
});

Deno.test("code inside bold is not Expressible, however it is spelt", () => {
  for (
    const [markdown, construct] of [
      ["**`x`**", "inline code inside bold"],
      ["__`x`__", "inline code inside bold"],
      ["**a\n`x`**", "inline code inside bold"],
      ["*`x`*", "inline code inside italics"],
    ]
  ) {
    const [finding] = findingsOf(markdown ?? "");

    assertEquals(finding?.rule, "unexpressible", markdown);
    assertEquals(finding?.match, construct, markdown);
  }
});

Deno.test("a not Expressible Finding carries toAdf's own message, at its node", () => {
  assertEquals(findingsOf("text\n\n**a `x`**"), [{
    rule: "unexpressible",
    line: 3,
    col: 5,
    match: "inline code inside bold",
    message:
      "ergon cannot write inline code inside bold. Jira's code formatting " +
      "combines only with a link. Move the code out of the formatting, or " +
      "drop the formatting.",
  }]);
});

Deno.test("every not Expressible construct is reported at once, in source order", () => {
  assertEquals(
    where("![a](a.png) and ![b](b.png)\n\n- [ ] a\n- b\n\n<br>\n"),
    [
      "1:1 unexpressible an image",
      "1:17 unexpressible an image",
      "3:1 unexpressible a list that is only partly a checklist",
      "6:1 unexpressible raw HTML",
    ],
  );
});

Deno.test("a nesting ADF forbids is reported at the nested block", () => {
  assertEquals(where("- item\n\n  | a |\n  | --- |\n  | b |\n"), [
    "3:3 unexpressible a table inside a list item",
  ]);
});

Deno.test("a task holding more than a line is reported at its item", () => {
  assertEquals(where("- [ ] one\n- [x] two\n\n  more\n"), [
    "2:1 unexpressible a block inside a task",
  ]);
});

Deno.test("a column alignment is reported at its table", () => {
  assertEquals(where("text\n\n| a |\n| :-- |\n| b |\n"), [
    "3:1 unexpressible a column alignment",
  ]);
});

Deno.test("a partly ticked list is refused, but two lists side by side are not", () => {
  assertEquals(where("- a\n- [ ] b\n"), [
    "1:1 unexpressible a list that is only partly a checklist",
  ]);
  assertEquals(findingsOf("- a\n* [ ] b\n"), []);
});

Deno.test("a wiki heading is flagged at the start of any line of a paragraph", () => {
  assertEquals(findingsOf("h3. Title"), [{
    rule: "wiki",
    line: 1,
    col: 1,
    match: "h3.",
    message: 'Jira wiki heading "h3."; write "###"',
  }]);
  assertEquals(where("- h1. x"), ["1:3 wiki h1."]);
  assertEquals(where("> intro\n> h6. x"), ["2:3 wiki h6."]);
  assertEquals(where("a\\\nh2. b"), ["2:1 wiki h2."]);
  assertEquals(where("h4.\tTabbed"), ["1:1 wiki h4."]);
});

Deno.test("a wiki heading needs its space, and is not one mid-line or in code", () => {
  assertEquals(findingsOf("h3.x"), []);
  assertEquals(findingsOf("h3: Title"), []);
  assertEquals(findingsOf("see h3. later"), []);
  assertEquals(findingsOf("h7. no such level"), []);
  assertEquals(findingsOf("```\nh3. Title\n```"), []);
});

Deno.test("wiki monospace is flagged in text, even split by emphasis", () => {
  assertEquals(findingsOf("use {{var}} here"), [{
    rule: "wiki",
    line: 1,
    col: 5,
    match: "{{var}}",
    message: 'wiki monospace "{{var}}"; use backticks',
  }]);
  assertEquals(where("{{**x**}}"), ["1:1 wiki {{x}}"]);
  assertEquals(where("| a |\n| --- |\n| {{b}} |"), ["3:3 wiki {{b}}"]);
  assertEquals(where("# Use {{var}}"), ["1:7 wiki {{var}}"]);
  assertEquals(where("a **{{x}}**"), ["1:5 wiki {{x}}"]);
});

Deno.test("wiki monospace in a code span or a fence is not flagged", () => {
  assertEquals(findingsOf("`{{var}}`"), []);
  assertEquals(findingsOf("{{`var`}}"), []);
  assertEquals(findingsOf("{{ `var` }}"), []);
  assertEquals(findingsOf("```\n{{var}}\n```"), []);
  assertEquals(findingsOf("{{}} and {{\nwrapped}}"), []);
});

Deno.test("a wiki block is flagged in text, with the fix for its kind", () => {
  assertEquals(
    findingsOf("{code:java}\nx\n{code}").map((finding) => finding.message),
    [
      'wiki block "{code:java}"; use a fenced block',
      'wiki block "{code}"; use a fenced block',
    ],
  );
  assertEquals(
    [
      "{noformat}",
      "{quote}",
      "{panel:title=x}",
      "{color:red}",
    ].map((markdown) => findingsOf(markdown)[0]?.message),
    [
      'wiki block "{noformat}"; use a fenced block',
      'wiki block "{quote}"; use a "> " quote',
      'wiki block "{panel:title=x}"; use a "> " quote',
      'wiki block "{color:red}"; markdown has no colour; drop it',
    ],
  );
  assertEquals(where("a\n{code}"), ["2:1 wiki {code}"]);
  assertEquals(where("{code:java\n}"), ["1:1 wiki {code:java"]);
  assertEquals(where("{color:`red`}"), ["1:1 wiki {color:"]);
});

Deno.test("a wiki block in a code span or a fence, or a near miss, is not flagged", () => {
  assertEquals(findingsOf("`{code}`"), []);
  assertEquals(findingsOf("```\n{code}\n```"), []);
  assertEquals(findingsOf("{codes} {code-x} {colour}"), []);
});

Deno.test("a pipe table with no delimiter row is flagged at its header", () => {
  assertEquals(findingsOf("| a | b |\n| c | d |"), [{
    rule: "table",
    line: 1,
    col: 1,
    match: "| a | b |",
    message:
      'pipe table with no delimiter row; add "| --- | --- |" under the header',
  }]);
  assertEquals(where("text\n\n- | a | b\n  | c | d"), ["3:3 table | a | b"]);
  assertEquals(where("> | a |\n> | b |"), ["1:3 table | a |"]);
});

Deno.test("a real table, a single piped line and ergon's own readback are not flagged", () => {
  assertEquals(findingsOf("| a | b |\n| --- | --- |\n| c | d |"), []);
  assertEquals(findingsOf("| a | b |"), []);
  assertEquals(findingsOf("| a | b |\nand prose"), []);
  assertEquals(findingsOf("\\| a | b |\n\\| c | d |"), []);
});

Deno.test("a local path is flagged for every prefix the rule knows", () => {
  for (
    const path of [
      "/Users/me/notes.md",
      "/home/me/notes.md",
      "/tmp/out.log",
      "/private/var/x",
      "/var/folders/xy/T/out",
      "~/notes.md",
      "$TMPDIR/out.log",
      ".scratch/plan.md",
      "file:///etc/hosts",
    ]
  ) {
    assertEquals(where(`see ${path}, then`), [`1:5 local-path ${path}`], path);
  }
  assertEquals(where("see ./.scratch/plan.md"), [
    "1:7 local-path .scratch/plan.md",
  ]);
});

Deno.test("a local path is flagged with the fix a teammate needs", () => {
  assertEquals(
    findingsOf("/tmp/x")[0]?.message,
    'local path "/tmp/x"; a ' +
      "teammate can't open it. Link the file on GitHub, or quote what matters",
  );
});

Deno.test("a path that only looks local is not flagged", () => {
  for (
    const text of [
      "https://example.com/tmp/x",
      "src/home/page.ts",
      "a~/b",
      "$TMPDIRS",
      "my.scratch/x",
      "afile://x",
      "/usr/local/bin",
    ]
  ) {
    assertEquals(findingsOf(text), [], text);
  }
});

Deno.test("a local path is flagged in a code span, a fence and a link target", () => {
  assertEquals(where("run `cat /tmp/a /tmp/b`"), [
    "1:10 local-path /tmp/a",
    "1:17 local-path /tmp/b",
  ]);
  assertEquals(where("intro\n\n```sh\nls\ncat /tmp/a\n```"), [
    "5:5 local-path /tmp/a",
  ]);
  assertEquals(where("the [log](/tmp/run.log) and [/tmp/a](/tmp/a)"), [
    "1:11 local-path /tmp/run.log",
    "1:30 local-path /tmp/a",
    "1:38 local-path /tmp/a",
  ]);
  assertEquals(where("[see /tmp/a](/tmp/a)"), [
    "1:6 local-path /tmp/a",
    "1:14 local-path /tmp/a",
  ]);
  assertEquals(where("`diff /tmp/a /tmp/a`"), [
    "1:7 local-path /tmp/a",
    "1:14 local-path /tmp/a",
  ]);
  assertEquals(where("<file:///tmp/a>"), ["1:2 local-path file:///tmp/a"]);
  assertEquals(where("[](/tmp/a)"), ["1:4 local-path /tmp/a"]);
});

Deno.test("a position counts past escapes and container prefixes", () => {
  assertEquals(where("a\\_b /tmp/x"), ["1:6 local-path /tmp/x"]);
  assertEquals(where("> one\n>   two /tmp/x"), ["2:9 local-path /tmp/x"]);
  assertEquals(where("- one\n  two {{x}}"), ["2:7 wiki {{x}}"]);
  assertEquals(where("a\r\n/tmp/x"), ["2:1 local-path /tmp/x"]);
  assertEquals(where("a \n/tmp/x"), ["2:1 local-path /tmp/x"]);
  assertEquals(where("a\\b /tmp/x"), ["1:5 local-path /tmp/x"]);
  assertEquals(where("see /tmp/a\\_b"), ["1:5 local-path /tmp/a_b"]);
});

Deno.test("a path loses the punctuation that ends its sentence", () => {
  assertEquals(where("is it in /tmp/x?!"), ["1:10 local-path /tmp/x"]);
});

Deno.test("Findings on one line come in column order, whatever found them", () => {
  assertEquals(where("/tmp/x then {{y}} and ![i](i.png)"), [
    "1:1 local-path /tmp/x",
    "1:13 wiki {{y}}",
    "1:23 unexpressible an image",
  ]);
});

Deno.test("--allow waives the rule it names and no other", () => {
  const markdown = "h3. Notes from /tmp/x\n\n| a |\n| b |";

  assertEquals(
    findingsOf(markdown, ["wiki"]).map((finding) => finding.rule),
    ["local-path", "table"],
  );
  assertEquals(
    findingsOf(markdown, ["wiki", "table", "local-path"]),
    [],
  );
});

Deno.test("--allow never waives a construct that is not Expressible", () => {
  assertEquals(
    findingsOf("![a](a.png) /tmp/x", ["wiki", "table", "local-path"])
      .map((finding) => finding.rule),
    ["unexpressible"],
  );
});

const CURRENT =
  "Written by someone in /Users/them/notes.md.\n\nSecond paragraph.";

function replacing(markdown: string, current = CURRENT) {
  return waiveExisting(findingsOf(markdown), current);
}

Deno.test("a Replacement notes a Suspect match the current content already has", () => {
  assertEquals(
    replacing(
      "Written by someone in /Users/them/notes.md.\n\nSecond, edited.",
    ),
    {
      findings: [],
      notes: [{
        rule: "local-path",
        line: 1,
        col: 23,
        match: "/Users/them/notes.md",
        message: 'local path "/Users/them/notes.md"; a teammate can\'t open ' +
          "it. Link the file on GitHub, or quote what matters",
      }],
    },
  );
});

Deno.test("a Replacement refuses a second copy of a match it already has", () => {
  const checked = replacing(
    "From /Users/them/notes.md.\n\nAgain /Users/them/notes.md.",
  );

  assertEquals(checked.notes.map((note) => note.line), [1]);
  assertEquals(checked.findings.map((finding) => finding.line), [3]);
});

Deno.test("a Replacement lets an existing match move to another paragraph", () => {
  assertEquals(
    replacing("Second paragraph.\n\nMoved: /Users/them/notes.md").findings,
    [],
  );
});

Deno.test("a Replacement refuses a match the current content does not have", () => {
  const checked = replacing("Mine: /Users/me/notes.md");

  assertEquals(checked.findings.map((finding) => finding.match), [
    "/Users/me/notes.md",
  ]);
  assertEquals(checked.notes, []);
});

Deno.test("a Replacement matches by rule as well as by text", () => {
  assertEquals(
    replacing("{code}", "`{code}`").findings.map((finding) => finding.rule),
    ["wiki"],
  );
});

Deno.test("a Replacement never waives a construct that is not Expressible", () => {
  assertEquals(
    replacing("![i](i.png)", "![i](i.png)").findings.map((f) => f.rule),
    ["unexpressible"],
  );
});

Deno.test("a construct inside one that is not Expressible is reported too", () => {
  assertEquals(where("- [ ] one\n\n  **`x`**\n"), [
    "1:1 unexpressible a block inside a task",
    "3:5 unexpressible inline code inside bold",
  ]);
  assertEquals(where("[**`x`**][r]\n\n[r]: https://a.example\n"), [
    "1:1 unexpressible a link reference",
    "1:4 unexpressible inline code inside bold",
    "3:1 unexpressible a link definition",
  ]);
});
