import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// Os agentes em .claude/agents citam caminhos do projeto como convenção.
// Este teste acusa quando um arquivo citado é movido ou removido.

const ROOT = join(import.meta.dir, "..");
const AGENTS_DIR = join(ROOT, ".claude/agents");
const PATH_PREFIX = /^(src|tests|prisma|scripts|src-tauri|\.claude)\//;
const ROOT_FILE = /^[\w.-]+\.(md|ts|mjs|json|yaml|yml)$/;

function citedPaths(markdown: string): string[] {
  const paths = new Set<string>();
  for (const match of markdown.matchAll(/`([^`\s]+)`/g)) {
    const value = match[1].replace(/:\d+$/, "");
    if (/[*<>{}$]/.test(value)) continue;
    if (PATH_PREFIX.test(value) || ROOT_FILE.test(value)) paths.add(value);
  }
  return [...paths];
}

describe("agentes do projeto", () => {
  const files = readdirSync(AGENTS_DIR).filter((file) => file.endsWith(".md"));

  test("existem agentes definidos", () => {
    expect(files.length).toBeGreaterThan(0);
  });

  for (const file of files) {
    test(`${file} cita apenas caminhos existentes`, () => {
      const markdown = readFileSync(join(AGENTS_DIR, file), "utf8");
      const missing = citedPaths(markdown).filter(
        (path) => !existsSync(join(ROOT, path)),
      );
      expect(missing).toEqual([]);
    });
  }

  test("o hook de leitura referenciado existe", () => {
    expect(existsSync(join(ROOT, ".claude/hooks/readonly-bash.mjs"))).toBe(true);
  });
});
