import { convert, type MdNode, parseMarkdown } from "./adf.ts";

export type SuspectRule = "wiki" | "table" | "local-path";

export type Rule = SuspectRule | "unexpressible";

export interface Finding {
  rule: Rule;
  line: number;
  col: number;
  match: string;
  message: string;
}

export interface DraftCheck {
  markdown: string;
  allow: ReadonlySet<SuspectRule>;
}

export interface WaivedFindings {
  findings: Finding[];
  notes: Finding[];
}

interface Parsed {
  source: string;
  tree: MdNode;
}

type Located = Omit<Finding, "rule">;

const SUSPECT: Record<SuspectRule, (draft: Parsed) => Located[]> = {
  wiki: wikiMarkup,
  table: tablesWithoutDelimiterRow,
  "local-path": localPaths,
};

export const SUSPECT_RULES = Object.keys(SUSPECT) as SuspectRule[];

export function checkDraft({ markdown, allow }: DraftCheck): Finding[] {
  const draft = parse(markdown);

  return inSourceOrder([
    ...convert(draft.tree).refusals.map(({ error, node }): Finding => ({
      rule: "unexpressible",
      line: node.position.start.line,
      col: node.position.start.column,
      match: error.construct,
      message: error.message,
    })),
    ...suspectMatches(draft).filter((match) => !allow.has(match.rule)),
  ]);
}

export function waiveExisting(
  findings: Finding[],
  current: string,
): WaivedFindings {
  const existing = tally(suspectMatches(parse(current)));
  const notes: Finding[] = [];

  const kept = findings.filter((finding) => {
    const left = existing.get(keyOf(finding)) ?? 0;

    if (left === 0) return true;

    existing.set(keyOf(finding), left - 1);
    notes.push(finding);
    return false;
  });

  return { findings: kept, notes };
}

export function formatFinding(label: string, finding: Finding): string {
  return `${label}:${finding.line}:${finding.col}: ${finding.rule}: ${finding.message}`;
}

function parse(source: string): Parsed {
  return { source, tree: parseMarkdown(source) };
}

function suspectMatches(
  draft: Parsed,
): Array<Finding & { rule: SuspectRule }> {
  return SUSPECT_RULES.flatMap((rule) =>
    SUSPECT[rule](draft).map((located) => ({ rule, ...located }))
  );
}

function tally(matches: Finding[]): Map<string, number> {
  const counts = new Map<string, number>();

  for (const match of matches) {
    counts.set(keyOf(match), (counts.get(keyOf(match)) ?? 0) + 1);
  }

  return counts;
}

function keyOf(finding: Finding): string {
  return `${finding.rule}\n${finding.match}`;
}

function inSourceOrder(findings: Finding[]): Finding[] {
  return findings.sort((a, b) => a.line - b.line || a.col - b.col);
}

const WIKI_BLOCK_FIXES = {
  code: "use a fenced block",
  noformat: "use a fenced block",
  quote: 'use a "> " quote',
  panel: 'use a "> " quote',
  color: "markdown has no colour; drop it",
};

type WikiBlock = keyof typeof WIKI_BLOCK_FIXES;

const WIKI: Array<{
  pattern: RegExp;
  message: (match: RegExpMatchArray) => string;
}> = [
  {
    pattern: /(?<=^|\n)h([1-6])\.(?=[ \t])/g,
    message: ([heading, level]) =>
      `Jira wiki heading "${heading}"; write "${"#".repeat(Number(level))}"`,
  },
  {
    pattern: /\{\{[^\n\uFFFC]+?\}\}/g,
    message: ([monospace]) => `wiki monospace "${monospace}"; use backticks`,
  },
  {
    pattern: /\{(code|noformat|panel|quote|color)(?:\}|:[^}\n\uFFFC]*\}?)/g,
    message: ([macro, name]) =>
      `wiki block "${macro}"; ${WIKI_BLOCK_FIXES[name as WikiBlock]}`,
  },
];

const PROSE_BLOCKS = new Set(["paragraph", "heading", "tableCell"]);

function wikiMarkup(draft: Parsed): Located[] {
  return descendants(draft.tree)
    .filter((node) => PROSE_BLOCKS.has(node.type))
    .flatMap((block) => {
      const prose = proseOf(block);

      return WIKI.flatMap(({ pattern, message }) =>
        [...prose.text.matchAll(pattern)].map((match) => ({
          ...pointAt(draft.source, prose.offsetOf(draft.source, match.index)),
          match: match[0],
          message: message(match),
        }))
      );
    });
}

interface Run {
  node: MdNode;
  text: string;
}

function runsOf(node: MdNode): Run[] {
  switch (node.type) {
    case "text":
      return [{ node, text: node.value as string }];
    case "break":
      return [{ node, text: "\n" }];
    default:
      return node.children
        ? node.children.flatMap(runsOf)
        : [{ node, text: "\uFFFC" }];
  }
}

function proseOf(block: MdNode): {
  text: string;
  offsetOf(source: string, index: number): number;
} {
  const runs = (block.children as MdNode[]).flatMap(runsOf);
  const ends = runs.reduce<number[]>(
    (sums, run) => [...sums, (sums.at(-1) ?? 0) + run.text.length],
    [],
  );

  return {
    text: runs.map((run) => run.text).join(""),
    offsetOf: (source, index) => {
      const at = ends.findIndex((end) => index < end);
      const run = runs[at] as Run;

      return textOffset(
        source,
        run.node,
        index - (ends[at] as number) + run.text.length,
      );
    },
  };
}

function textOffset(source: string, node: MdNode, index: number): number {
  return (node.value as string).slice(0, index).split("").reduce(
    (at, char) => {
      if (char === "\n") {
        const next = source.indexOf("\n", at) + 1;
        return next + source.slice(next).search(/[^ \t>]/);
      }

      return source.charAt(at) === "\\" && source.charAt(at + 1) === char
        ? at + 2
        : at + 1;
    },
    node.position.start.offset,
  );
}

function tablesWithoutDelimiterRow(draft: Parsed): Located[] {
  return descendants(draft.tree)
    .filter((node) => node.type === "paragraph")
    .flatMap((paragraph) => {
      const { start, end } = paragraph.position;
      const lines = draft.source.slice(start.offset, end.offset).split(
        /\r?\n/,
      );

      return lines.length > 1 && lines.every((line) => /^[ \t>]*\|/.test(line))
        ? [{
          line: start.line,
          col: start.column,
          match: lines[0] as string,
          message:
            'pipe table with no delimiter row; add "| --- | --- |" under the header',
        }]
        : [];
    });
}

const LOCAL_PATH =
  /(?:(?<![\w.~/-])(?:\/(?:Users|home|tmp|private|var\/folders)\/|~\/)|\$TMPDIR(?!\w)|(?<![\w-])\.scratch\/|(?<![\w+.-])file:\/\/)[^\s"'`<>()[\]{}|]*/g;

function localPaths(draft: Parsed): Located[] {
  return descendants(draft.tree).flatMap((node) => {
    switch (node.type) {
      case "text":
        return pathsIn(node.value as string).map(({ path, index }) =>
          localPath(
            path,
            pointAt(draft.source, textOffset(draft.source, node, index)),
          )
        );

      case "inlineCode":
      case "code":
        return verbatimPaths(
          draft.source,
          node.value as string,
          node.position.start,
        );

      case "link":
        return draft.source.charAt(node.position.start.offset) === "["
          ? verbatimPaths(
            draft.source,
            node.url as string,
            (node.children as MdNode[]).at(-1)?.position.end ??
              node.position.start,
          )
          : [];

      default:
        return [];
    }
  });
}

function verbatimPaths(
  source: string,
  value: string,
  from: { offset: number },
): Located[] {
  let cursor = from.offset;

  return pathsIn(value).map(({ path }) => {
    cursor = source.indexOf(path, cursor);
    const located = localPath(path, pointAt(source, cursor));
    cursor += path.length;
    return located;
  });
}

function pathsIn(value: string): Array<{ path: string; index: number }> {
  return [...value.matchAll(LOCAL_PATH)].map((match) => ({
    path: match[0].replace(/[.,;:!?]+$/, ""),
    index: match.index,
  }));
}

function localPath(
  path: string,
  point: { line: number; col: number },
): Located {
  return {
    ...point,
    match: path,
    message: `local path "${path}"; a teammate can't open it. ` +
      "Link the file on GitHub, or quote what matters",
  };
}

function descendants(node: MdNode): MdNode[] {
  return node.children ? [node, ...node.children.flatMap(descendants)] : [node];
}

function pointAt(
  source: string,
  offset: number,
): { line: number; col: number } {
  const before = source.slice(0, offset);

  return {
    line: before.split("\n").length,
    col: offset - before.lastIndexOf("\n"),
  };
}
