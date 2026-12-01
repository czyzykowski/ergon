import { dirname, fromFileUrl } from "path/mod.ts";
import { resolveConfigPath } from "../src/config.ts";

const MAIN = fromFileUrl(new URL("../src/main.ts", import.meta.url));

const PERMISSIONS_OF_THE_INSTALLED_BINARY = [
  "--allow-net",
  "--allow-read",
  "--allow-env",
  "--allow-write",
  "--allow-run",
];

export interface Run {
  code: number;
  stdout: string;
  stderr: string;
}

export interface TestProject {
  key: string;
  sprintFieldId: string;
}

export const UNREACHABLE_JIRA = "http://127.0.0.1:9";

const PCK: TestProject = { key: "PCK", sprintFieldId: "customfield_10010" };

export async function spawnErgon(
  overrides: Record<string, string>,
  args: string[],
  input?: string,
): Promise<Run> {
  const env = { ...Deno.env.toObject(), ...overrides };
  delete env.NO_COLOR;
  delete env.DENO_COVERAGE_DIR;

  const child = new Deno.Command(Deno.execPath(), {
    args: ["run", ...PERMISSIONS_OF_THE_INSTALLED_BINARY, MAIN, ...args],
    clearEnv: true,
    env,
    stdin: input === undefined ? "inherit" : "piped",
    stdout: "piped",
    stderr: "piped",
  }).spawn();

  if (input !== undefined) {
    const writer = child.stdin.getWriter();
    await writer.write(new TextEncoder().encode(input));
    await writer.close();
  }

  const { code, stdout, stderr } = await child.output();
  const decoder = new TextDecoder();

  return {
    code,
    stdout: decoder.decode(stdout),
    stderr: decoder.decode(stderr),
  };
}

export async function withTestHome<T>(
  test: (env: Record<string, string>) => Promise<T>,
  jiraBaseUrl = UNREACHABLE_JIRA,
  project = PCK,
): Promise<T> {
  const home = await Deno.makeTempDir();
  const configPath = resolveConfigPath(home);

  try {
    await Deno.mkdir(dirname(configPath), { recursive: true });
    await Deno.writeTextFile(
      configPath,
      [
        "jira:",
        `  baseUrl: ${jiraBaseUrl}`,
        "  email: test@example.com",
        "  apiToken: token",
        "clockwork:",
        "  baseUrl: http://127.0.0.1:9",
        "  apiToken: token",
        "defaults:",
        "  projects:",
        `    ${project.key}:`,
        "      fields:",
        `        sprintFieldId: ${project.sprintFieldId}`,
      ].join("\n"),
    );

    return await test({ HOME: home, DENO_DIR: await moduleCacheOutsideHome() });
  } finally {
    await Deno.remove(home, { recursive: true });
  }
}

async function moduleCacheOutsideHome(): Promise<string> {
  const info = await new Deno.Command(Deno.execPath(), {
    args: ["info", "--json"],
  }).output();
  return JSON.parse(new TextDecoder().decode(info.stdout)).denoDir;
}
