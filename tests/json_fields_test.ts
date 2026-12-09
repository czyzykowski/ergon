import { assertEquals } from "testing/asserts.ts";
import {
  type JsonField,
  type JsonOutput,
  renderJsonHelp,
} from "../src/json_fields.ts";
import { assertConforms, conformanceProblems } from "./json_conformance.ts";

const ISSUE_LIKE: readonly JsonField[] = [
  { key: "key", type: "string" },
  {
    key: "parentKey",
    type: "string|null",
    meaning: "The Parent's key, Epic or not.",
  },
  {
    key: "sprints",
    type: "Sprint[]",
    meaning: "Every Sprint it was in.",
    absent: "Absent if the project has no sprint field id.",
    fields: [
      { key: "name", type: "string" },
      { key: "state", type: "string" },
    ],
  },
  {
    key: "links",
    type: "Link[]",
    absent: "get only (Absent from ls and search).",
    fields: [
      {
        key: "phrase",
        type: "string",
        meaning: "How the Link reads from this issue.",
      },
    ],
  },
];

Deno.test("a record's fields render as aligned columns, nested keys indented under their owner", () => {
  assertEquals(
    renderJsonHelp({ kind: "record", fields: ISSUE_LIKE }),
    [
      "JSON fields (--json), one record:",
      "  key        string",
      "  parentKey  string|null  The Parent's key, Epic or not.",
      "  sprints    Sprint[]     Every Sprint it was in. Absent if the project has no sprint field id.",
      "    .name    string",
      "    .state   string",
      "  links      Link[]       get only (Absent from ls and search).",
      "    .phrase  string       How the Link reads from this issue.",
    ].join("\n"),
  );
});

Deno.test("a list's heading says it is an array of records", () => {
  assertEquals(
    renderJsonHelp({ kind: "list", fields: [{ key: "id", type: "number" }] }),
    "JSON fields (--json), an array of records:\n  id  number",
  );
});

Deno.test("a bare list of strings is one line", () => {
  assertEquals(
    renderJsonHelp({ kind: "strings", meaning: "Each is a label." }),
    "JSON fields (--json), an array of strings: Each is a label.",
  );
});

const RECORD: JsonOutput = { kind: "record", fields: ISSUE_LIKE };

Deno.test("a record holding every documented key conforms", () => {
  assertConforms({
    key: "SCRUM-1",
    parentKey: null,
    sprints: [{ name: "Sprint 1", state: "active" }],
    links: [],
  }, RECORD);
});

Deno.test("an Absent-able key may be missing, and no other", () => {
  assertEquals(conformanceProblems({ key: "SCRUM-1" }, RECORD), [
    "$.parentKey: missing",
  ]);
});

Deno.test("a key the descriptor does not list fails conformance", () => {
  assertEquals(
    conformanceProblems({ key: "SCRUM-1", parentKey: null, epicKey: "X" }, {
      kind: "record",
      fields: ISSUE_LIKE,
    }),
    ["$.epicKey: not in the descriptor"],
  );
});

Deno.test("conformance reaches into nested records in a list", () => {
  assertEquals(
    conformanceProblems([{
      key: "SCRUM-1",
      parentKey: "SCRUM-5",
      sprints: [{ name: "Sprint 1" }, { name: "Sprint 2", state: "", id: 3 }],
      links: [{ phrase: "blocks", key: "SCRUM-2" }],
    }], { kind: "list", fields: ISSUE_LIKE }),
    [
      "$[0].sprints[0].state: missing",
      "$[0].sprints[1].id: not in the descriptor",
      "$[0].links[0].key: not in the descriptor",
    ],
  );
});

Deno.test("conformance reaches into a nested record that is not a list", () => {
  const visibility: JsonOutput = {
    kind: "record",
    fields: [{
      key: "visibility",
      type: "Visibility|null",
      fields: [{ key: "type", type: "string" }],
    }],
  };

  assertEquals(conformanceProblems({ visibility: null }, visibility), []);
  assertEquals(conformanceProblems({ visibility: {} }, visibility), [
    "$.visibility.type: missing",
  ]);
});

Deno.test("a list where a record is documented, or the reverse, fails conformance", () => {
  assertEquals(conformanceProblems([], RECORD), ["$: not a record"]);
  assertEquals(
    conformanceProblems({}, { kind: "list", fields: ISSUE_LIKE }),
    ["$: not an array"],
  );
});

Deno.test("a bare string list conforms only when every item is a string", () => {
  const labels: JsonOutput = { kind: "strings", meaning: "Each is a label." };

  assertEquals(conformanceProblems(["a", "b"], labels), []);
  assertEquals(conformanceProblems(["a", 1], labels), [
    "$: not an array of strings",
  ]);
});

Deno.test("a descriptor with a blank part fails conformance, however deep", () => {
  assertEquals(
    conformanceProblems({}, {
      kind: "record",
      fields: [{
        key: "id",
        type: "",
        meaning: " ",
        absent: "",
        fields: [{ key: "", type: "string" }],
      }],
    }),
    [
      "$.id: the descriptor's type is blank",
      "$.id: the descriptor's meaning is blank",
      "$.id: the descriptor's absent is blank",
      "$.id.: the descriptor's key is blank",
    ],
  );
  assertEquals(conformanceProblems([], { kind: "strings", meaning: "" }), [
    "$: the descriptor's meaning is blank",
  ]);
});
