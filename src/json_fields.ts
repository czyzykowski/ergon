export interface JsonField {
  key: string;
  type: string;
  meaning?: string;
  absent?: string;
  fields?: readonly JsonField[];
}

export type JsonOutput =
  | { kind: "record"; fields: readonly JsonField[] }
  | { kind: "list"; fields: readonly JsonField[] }
  | { kind: "strings"; meaning: string };

const HEADING = "JSON fields (--json)";

const SHAPES = {
  record: "one record",
  list: "an array of records",
} as const;

interface Row {
  key: string;
  type: string;
  note: string;
}

export function renderJsonHelp(output: JsonOutput): string {
  if (output.kind === "strings") {
    return `${HEADING}, an array of strings: ${output.meaning}`;
  }

  const rows = rowsOf(output.fields, 0);
  const keyWidth = widest(rows.map((row) => row.key));
  const typeWidth = widest(rows.map((row) => row.type));

  return [
    `${HEADING}, ${SHAPES[output.kind]}:`,
    ...rows.map((row) =>
      `  ${row.key.padEnd(keyWidth)}  ${
        row.type.padEnd(typeWidth)
      }  ${row.note}`.trimEnd()
    ),
  ].join("\n");
}

function rowsOf(fields: readonly JsonField[], depth: number): Row[] {
  return fields.flatMap((field) => [
    {
      key: `${"  ".repeat(depth)}${depth > 0 ? "." : ""}${field.key}`,
      type: field.type,
      note: [field.meaning, field.absent].filter(Boolean).join(" "),
    },
    ...rowsOf(field.fields ?? [], depth + 1),
  ]);
}

function widest(values: readonly string[]): number {
  return Math.max(...values.map((value) => value.length));
}
