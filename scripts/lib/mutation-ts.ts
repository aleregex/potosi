/**
 * Mutants of a TypeScript file, made with the installed compiler's parser. The
 * changes are of the kinds cargo-mutants makes in Rust, plus the ones that turn
 * a rounding around: this is used on `lib/potosi/pricing.ts`.
 *
 * Every change keeps the type of the expression, so none is caught just because
 * a number met a bigint.
 */
import ts from "typescript";

export interface TextMutant {
  line: number;
  column: number;
  mutation: string;
  /** The whole file with this one change. */
  text: string;
}

const K = ts.SyntaxKind;
const OPERATORS = new Map<ts.SyntaxKind, string[]>([
  [K.LessThanToken, ["<=", ">"]],
  [K.LessThanEqualsToken, ["<", ">"]],
  [K.GreaterThanToken, [">=", "<"]],
  [K.GreaterThanEqualsToken, [">", "<"]],
  [K.EqualsEqualsEqualsToken, ["!=="]],
  [K.ExclamationEqualsEqualsToken, ["==="]],
  [K.AmpersandAmpersandToken, ["||"]],
  [K.BarBarToken, ["&&"]],
  [K.PlusToken, ["-", "*"]],
  [K.MinusToken, ["+", "/"]],
  [K.AsteriskToken, ["+", "/"]],
  [K.SlashToken, ["*", "%"]],
]);
const OPPOSITES: Record<string, string> = { mulDivFloor: "mulDivCeil", mulDivCeil: "mulDivFloor", min: "max", floor: "ceil" };

/** What a function returns when its body is gone, by its declared type. */
function emptyValues(type: ts.TypeNode | undefined, file: ts.SourceFile): string[] {
  const written = type?.getText(file) ?? "";
  if (written === "void") return [""];
  if (written === "number") return ["0", "1"];
  if (written === "bigint") return ["0n", "1n"];
  if (written.endsWith("[]")) return ["[]"];
  if (written.endsWith("| undefined")) return ["undefined"];
  if (type && ts.isTypeLiteralNode(type)) {
    const fields = type.members.map((member) => {
      if (!ts.isPropertySignature(member) || member.type?.getText(file) !== "bigint") throw new Error(`cannot empty ${written}`);
      return `${member.name.getText(file)}: 0n`;
    });
    return [`{ ${fields.join(", ")} }`];
  }
  throw new Error(`no empty value for the type "${written}"`);
}

export function mutantsOf(name: string, source: string): TextMutant[] {
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true);
  const found: TextMutant[] = [];
  let inside = "";

  function change(node: ts.Node, to: string, mutation: string): void {
    const start = node.getStart(file);
    const { line, character } = file.getLineAndCharacterOfPosition(start);
    const where = inside ? ` in ${inside}` : "";
    found.push({ line: line + 1, column: character + 1, mutation: mutation + where, text: source.slice(0, start) + to + source.slice(node.getEnd()) });
  }

  function visit(node: ts.Node): void {
    const outer = inside;
    if (ts.isFunctionDeclaration(node) && node.name && node.body) {
      inside = "";
      const own = node.name.text;
      for (const value of emptyValues(node.type, file)) change(node.body, `{ return ${value}; }`, `replace ${own} with ${value || "nothing"}`);
      inside = own;
    }
    if (ts.isBinaryExpression(node)) {
      const { operatorToken } = node;
      for (const to of OPERATORS.get(operatorToken.kind) ?? []) change(operatorToken, to, `replace ${operatorToken.getText(file)} with ${to}`);
    }
    if (ts.isIfStatement(node) || ts.isConditionalExpression(node)) {
      const condition = ts.isIfStatement(node) ? node.expression : node.condition;
      for (const to of ["true", "false"]) change(condition, to, `replace condition ${condition.getText(file)} with ${to}`);
    }
    if (ts.isCallExpression(node)) {
      const called = ts.isPropertyAccessExpression(node.expression) ? node.expression.name : node.expression;
      const to = Object.hasOwn(OPPOSITES, called.getText(file)) ? OPPOSITES[called.getText(file)] : undefined;
      if (to) change(called, to, `replace ${called.getText(file)} with ${to}`);
    }
    if (ts.isPrefixUnaryExpression(node) && node.operator === K.MinusToken) change(node, node.operand.getText(file), "delete -");
    ts.forEachChild(node, visit);
    inside = outer;
  }
  visit(file);
  return found;
}
