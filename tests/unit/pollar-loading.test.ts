// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { filesIn, nameIn } from "../../scripts/lib/paths";

const ROOT = join(__dirname, "../..");
/** The only files of the published app that have it: the client of each network, the screens for bolivianos, and the windows of Pollar that they may need. */
const ON_DEMAND = ["app/pollar-client.ts", "app/pollar-mainnet-client.ts", "app/cash/cash-pollar.tsx", "app/cash/pollar-window.tsx"];
const POLLAR = /^(@pollar\/|@creit\.tech\/stellar-wallets-kit)/;

/** What a file names in its imports: `now` comes with it, `later` is a download of its own. */
function imports(file: string): { now: string[]; later: string[] } {
  const now: string[] = [];
  const later: string[] = [];
  const visit = (node: ts.Node) => {
    if ((ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly) || (ts.isExportDeclaration(node) && !node.isTypeOnly)) {
      if (node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) now.push(node.moduleSpecifier.text);
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && ts.isStringLiteral(node.arguments[0])) later.push(node.arguments[0].text);
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS));
  return { now, later };
}

function resolve(from: string, name: string): string | null {
  const base = name.startsWith("@/") ? join(ROOT, name.slice(2)) : name.startsWith(".") ? join(dirname(from), name) : null;
  if (base === null) return null;
  return [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")].find((path) => /\.tsx?$/.test(path) && existsSync(path)) ?? null;
}

/** Every file that arrives with `start`, and the ones that wait until they are asked for. */
function graph(start: string[]) {
  const seen = new Set<string>();
  const packages = new Set<string>();
  const waiting = new Set<string>();
  const queue = start.map((path) => join(ROOT, path));
  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    if (seen.has(file)) continue;
    seen.add(file);
    const { now, later } = imports(file);
    for (const name of now) {
      const found = resolve(file, name);
      if (found) queue.push(found);
      else packages.add(name);
    }
    for (const name of later) {
      const found = resolve(file, name);
      waiting.add(found ? nameIn(ROOT, found) : name);
    }
  }
  return { packages: [...packages], waiting: [...waiting], files: [...seen].map((file) => nameIn(ROOT, file)) };
}

describe("the code of Pollar", () => {
  // The page that tries it is for development only, and answers 404 in what is published.
  const pages = filesIn(ROOT, "app/**/{page,layout,not-found}.tsx").filter((path) => !path.includes("/dev/"));

  it("comes with no page: a visitor of the landing, or with a test account, never downloads it", () => {
    expect(pages.length).toBeGreaterThan(20);
    const { packages, waiting, files } = graph(pages);
    expect(files).toContain("app/potosi-provider.tsx");
    expect(packages.filter((name) => POLLAR.test(name))).toEqual([]);
    // One is asked for when somebody goes to enter or is in through it, the other when somebody opens /cash.
    // Pollar's windows wait for a step of an order that only they do.
    const asked = [...waiting, ...graph(["app/cash/cash-pollar.tsx"]).waiting];
    for (const file of ON_DEMAND) {
      expect(files).not.toContain(file);
      expect(asked).toContain(file);
    }
  });

  it("is not in what loads later for other reasons either", () => {
    const later = graph(pages).waiting.filter((path) => !ON_DEMAND.includes(path) && existsSync(join(ROOT, path)));
    expect(graph(later).packages.filter((name) => POLLAR.test(name))).toEqual([]);
    for (const file of ON_DEMAND) expect(graph([file]).packages.filter((name) => POLLAR.test(name))).not.toEqual([]);
  });
});
