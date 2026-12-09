import { assertEquals } from "testing/asserts.ts";
import type { JsonField, JsonOutput } from "../src/json_fields.ts";

export function assertConforms(value: unknown, output: JsonOutput): void {
  assertEquals(conformanceProblems(value, output), []);
}

export function conformanceProblems(
  value: unknown,
  output: JsonOutput,
): string[] {
  if (output.kind === "strings") {
    const strings = Array.isArray(value) &&
      value.every((item) => typeof item === "string");
    return [
      ...(strings ? [] : ["$: not an array of strings"]),
      ...(output.meaning.trim()
        ? []
        : ["$: the descriptor's meaning is blank"]),
    ];
  }

  const descriptor = descriptorProblems(output.fields, "$");
  if (output.kind === "record") {
    return [...descriptor, ...recordProblems(value, output.fields, "$")];
  }

  return [...descriptor, ...listProblems(value, output.fields, "$")];
}

function descriptorProblems(
  fields: readonly JsonField[],
  path: string,
): string[] {
  return fields.flatMap((field) => {
    const at = `${path}.${field.key}`;
    const blank = blankParts(field)
      .map((part) => `${at}: the descriptor's ${part} is blank`);

    return [...blank, ...descriptorProblems(field.fields ?? [], at)];
  });
}

function blankParts(field: JsonField): string[] {
  const parts: [string, string | undefined][] = [
    ["key", field.key],
    ["type", field.type],
    ["meaning", field.meaning ?? "unset"],
    ["absent", field.absent ?? "unset"],
  ];

  return parts.filter(([, text]) => !text?.trim()).map(([part]) => part);
}

function listProblems(
  value: unknown,
  fields: readonly JsonField[],
  path: string,
): string[] {
  if (!Array.isArray(value)) return [`${path}: not an array`];

  return value.flatMap((item, index) =>
    recordProblems(item, fields, `${path}[${index}]`)
  );
}

function recordProblems(
  value: unknown,
  fields: readonly JsonField[],
  path: string,
): string[] {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return [`${path}: not a record`];
  }

  const record = value as Record<string, unknown>;
  const documented = new Set(fields.map((field) => field.key));
  const undocumented = Object.keys(record)
    .filter((key) => !documented.has(key))
    .map((key) => `${path}.${key}: not in the descriptor`);

  const fieldProblems = fields.flatMap((field) => {
    const at = `${path}.${field.key}`;
    if (!(field.key in record)) {
      return field.absent === undefined ? [`${at}: missing`] : [];
    }
    return nestedProblems(record[field.key], field.fields, at);
  });

  return [...undocumented, ...fieldProblems];
}

function nestedProblems(
  value: unknown,
  fields: readonly JsonField[] | undefined,
  path: string,
): string[] {
  if (fields === undefined || value === null) return [];

  return Array.isArray(value)
    ? listProblems(value, fields, path)
    : recordProblems(value, fields, path);
}
