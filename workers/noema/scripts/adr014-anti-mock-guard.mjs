#!/usr/bin/env node
/**
 * ADR-014 anti-mock guard: TypeScript AST scan of Worker sources.
 *
 * Finds (1) synthetic role-proxy / static-subset oracle markers and
 * (2) export/redaction flags pinned to a constant-true expression.
 * Comments are ignored by the parser. Invoked by
 * tests/test_adr014_anti_mock_guard.py (blocking in the offline pytest job).
 */
import { createRequire } from "node:module";
import { readdirSync, readFileSync } from "node:fs";
import { extname, join, relative } from "node:path";

const ts = createRequire(import.meta.url)("typescript");

const GATE_COMPACT = new Set(["exportready", "redactionverified"]);
const SCAN_EXTS = new Set([".ts", ".tsx", ".mts", ".cts", ".mjs", ".js"]);
const TEST_DIRS = new Set(["test", "tests", "__tests__"]);
const TEST_FILE = /\.(test|spec)\.(ts|tsx|mts|cts|js|mjs)$/;

function compact(name) {
  return String(name).toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function isGateName(name) {
  return typeof name === "string" && GATE_COMPACT.has(compact(name));
}

function markerKind(name) {
  const c = compact(name);
  if (c.includes("roleproxy")) return "role_proxy";
  if (c.includes("proxymillipoints")) return "proxy_millipoints";
  if (c.includes("staticsubset") || c === "issubset" || c === "issubsetof") {
    return "static_subset_oracle";
  }
  return null;
}

function scriptKindFor(fileName) {
  if (fileName.endsWith(".tsx")) return ts.ScriptKind.TSX;
  if (fileName.endsWith(".mts") || fileName.endsWith(".cts")) return ts.ScriptKind.TS;
  if (fileName.endsWith(".mjs") || fileName.endsWith(".cjs") || fileName.endsWith(".js")) {
    return ts.ScriptKind.JS;
  }
  return ts.ScriptKind.TS;
}

function parse(text, fileName = "snippet.ts") {
  return ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, scriptKindFor(fileName));
}

function lineOf(sf, node) {
  return sf.getLineAndCharacterOfPosition(node.getStart(sf, false)).line + 1;
}

function unwrap(node) {
  while (node) {
    if (
      ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isTypeAssertionExpression(node) ||
      ts.isSatisfiesExpression(node) ||
      ts.isNonNullExpression(node)
    ) {
      node = node.expression;
      continue;
    }
    break;
  }
  return node;
}

function foldedString(node) {
  node = unwrap(node);
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = foldedString(node.left);
    const right = foldedString(node.right);
    if (left !== null && right !== null) return left + right;
  }
  return null;
}

function isConstantFalsy(node, env) {
  node = unwrap(node);
  if (node.kind === ts.SyntaxKind.FalseKeyword || node.kind === ts.SyntaxKind.NullKeyword) return true;
  if (node.kind === ts.SyntaxKind.UndefinedKeyword) return true;
  if (ts.isIdentifier(node) && node.text === "undefined") return true;
  if (ts.isNumericLiteral(node) && Number(node.text) === 0) return true;
  if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && node.text === "") {
    return true;
  }
  if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken) {
    return isConstantTrue(node.operand, env);
  }
  return false;
}

function isAlwaysTruthy(node, env) {
  node = unwrap(node);
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (ts.isNumericLiteral(node) && Number(node.text) !== 0) return true;
  if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && node.text.length > 0) {
    return true;
  }
  if (ts.isArrayLiteralExpression(node) || ts.isObjectLiteralExpression(node)) return true;
  if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken) {
    return isConstantFalsy(node.operand, env);
  }
  if (ts.isIdentifier(node) && env && env.get(node.text) === true) return true;
  if (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    node.expression.name.text === "valueOf"
  ) {
    return isAlwaysTruthy(node.expression.expression, env);
  }
  return false;
}

function isBooleanCallTrue(node, env) {
  node = unwrap(node);
  return (
    ts.isCallExpression(node) &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === "Boolean" &&
    node.arguments.length === 1 &&
    isAlwaysTruthy(node.arguments[0], env)
  );
}

function isConstantTrue(node, env) {
  node = unwrap(node);
  if (isAlwaysTruthy(node, env) || isBooleanCallTrue(node, env)) return true;
  if (ts.isBinaryExpression(node)) {
    const op = node.operatorToken.kind;
    if (op === ts.SyntaxKind.BarBarToken) {
      return isConstantTrue(node.left, env) || isConstantTrue(node.right, env);
    }
    if (op === ts.SyntaxKind.QuestionQuestionToken) {
      return isConstantTrue(node.right, env);
    }
    if (op === ts.SyntaxKind.AmpersandAmpersandToken) {
      return isConstantTrue(node.left, env) && isConstantTrue(node.right, env);
    }
  }
  if (ts.isConditionalExpression(node)) {
    return isConstantTrue(node.whenTrue, env) && isConstantTrue(node.whenFalse, env);
  }
  return false;
}

function staticNameOf(node) {
  if (ts.isIdentifier(node) || ts.isPrivateIdentifier(node) || ts.isStringLiteral(node)) return node.text;
  if (ts.isNoSubstitutionTemplateLiteral(node) || ts.isNumericLiteral(node)) return node.text;
  if (ts.isComputedPropertyName(node)) return foldedString(node.expression);
  return null;
}

function gateNameFromLvalue(node) {
  node = unwrap(node);
  if (ts.isIdentifier(node) && isGateName(node.text)) return node.text;
  if (ts.isPropertyAccessExpression(node) && isGateName(node.name.text)) return node.name.text;
  if (ts.isElementAccessExpression(node)) {
    const name = foldedString(node.argumentExpression);
    if (isGateName(name)) return name;
  }
  return null;
}

function opensScope(node) {
  return (
    ts.isSourceFile(node) ||
    ts.isBlock(node) ||
    ts.isModuleBlock(node) ||
    ts.isCaseClause(node) ||
    ts.isDefaultClause(node) ||
    ts.isFunctionLike(node) ||
    ts.isClassLike(node)
  );
}

function analyze(text, fileName = "snippet.ts") {
  const sf = parse(text, fileName);
  const markers = [];
  const gates = [];
  const seenMarker = new Set();
  const seenGate = new Set();

  function addMarker(kind, node) {
    const line = lineOf(sf, node);
    const key = `${kind}:${line}:${node.getStart(sf)}`;
    if (seenMarker.has(key)) return;
    seenMarker.add(key);
    markers.push({ kind, line });
  }

  function addGate(node) {
    const line = lineOf(sf, node);
    const key = `${line}:${node.getStart(sf)}`;
    if (seenGate.has(key)) return;
    seenGate.add(key);
    gates.push({ line });
  }

  function considerName(name, node) {
    const kind = name ? markerKind(name) : null;
    if (kind) addMarker(kind, node);
  }

  function visit(node, env) {
    if (ts.isIdentifier(node) || ts.isPrivateIdentifier(node)) considerName(node.text, node);
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) considerName(node.text, node);

    if (ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) {
      const name = ts.isShorthandPropertyAssignment(node)
        ? staticNameOf(node.name)
        : staticNameOf(node.name);
      if (isGateName(name)) {
        const value = ts.isShorthandPropertyAssignment(node) ? node.name : node.initializer;
        if (isConstantTrue(value, env)) addGate(node);
      }
    } else if (ts.isPropertyDeclaration(node) || ts.isPropertySignature(node) || ts.isParameter(node)) {
      const name = staticNameOf(node.name);
      if (isGateName(name) && node.initializer && isConstantTrue(node.initializer, env)) {
        addGate(node);
      }
    } else if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      if (node.initializer && isGateName(node.name.text) && isConstantTrue(node.initializer, env)) {
        addGate(node);
      }
    } else if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      if (gateNameFromLvalue(node.left) && isConstantTrue(node.right, env)) addGate(node);
    } else if (ts.isLabeledStatement(node) && isGateName(node.label.text)) {
      const stmt = node.statement;
      const expr = ts.isExpressionStatement(stmt) ? stmt.expression : null;
      if (expr && isConstantTrue(expr, env)) addGate(node);
    }

    const childEnv = opensScope(node) ? new Map(env) : env;

    if (ts.isFunctionLike(node)) {
      for (const param of node.parameters) {
        if (ts.isIdentifier(param.name) && !isGateName(param.name.text) && param.initializer) {
          childEnv.set(param.name.text, isConstantTrue(param.initializer, env));
        }
      }
    }

    // Bind const names in this scope in source order, then visit initializers
    // against the env as it grows (so later consts can see earlier ones).
    ts.forEachChild(node, (child) => {
      if (
        (ts.isVariableStatement(child) || ts.isVariableDeclarationList(child)) &&
        childEnv !== env
      ) {
        const decls = ts.isVariableStatement(child)
          ? child.declarationList
          : child;
        const isConst = (decls.flags & ts.NodeFlags.Const) !== 0;
        if (isConst) {
          for (const decl of decls.declarations) {
            if (ts.isIdentifier(decl.name) && !isGateName(decl.name.text)) {
              childEnv.set(decl.name.text, Boolean(decl.initializer && isConstantTrue(decl.initializer, childEnv)));
            }
          }
        }
      }
      if (ts.isVariableDeclarationList(node) && (node.flags & ts.NodeFlags.Const) !== 0) {
        // Declarations themselves are visited below; binding already recorded
        // when the parent list/statement was seen.
      }
      visit(child, childEnv);
    });
  }

  visit(sf, new Map());
  return { markers, gates };
}

function shouldScan(root, absPath) {
  const rel = relative(root, absPath);
  const parts = rel.split(/[\\/]/);
  if (parts.includes("node_modules")) return false;
  if (rel.endsWith(".d.ts") || rel.endsWith(".d.mts") || rel.endsWith(".d.cts")) return false;
  const ext = extname(rel);
  if (!SCAN_EXTS.has(ext)) return false;
  const inTestDir = parts.some((p) => TEST_DIRS.has(p));
  if (inTestDir && TEST_FILE.test(rel)) return false;
  return true;
}

function listFiles(root) {
  const out = [];
  function walk(dir) {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const abs = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === "node_modules") continue;
        walk(abs);
      } else if (entry.isFile() && shouldScan(root, abs)) {
        out.push(abs);
      }
    }
  }
  walk(root);
  out.sort();
  return out;
}

function scanTree(root) {
  const files = listFiles(root);
  const findings = [];
  for (const abs of files) {
    const rel = relative(root, abs).replaceAll("\\", "/");
    const text = readFileSync(abs, "utf8");
    const { markers, gates } = analyze(text, abs);
    for (const hit of markers) findings.push(`${rel}:${hit.line}: mock marker ${hit.kind}`);
    for (const hit of gates) findings.push(`${rel}:${hit.line}: constant-true export gate flag`);
  }
  return {
    files: files.map((abs) => relative(root, abs).replaceAll("\\", "/")),
    findings,
  };
}


function analyzeGateSnippet(text) {
  const raw = analyze(text);
  if (raw.gates.length) return raw.gates;
  // Bare property fragments such as `export_ready: true,` parse as labeled
  // comma-expressions; wrap them as an object literal so the AST sees a property.
  return analyze(`({ ${text}\n})`, "snippet.ts").gates;
}

function readStdin() {
  return readFileSync(0, "utf8");
}

function main() {
  const mode = process.argv[2] || "tree";
  if (mode === "tree") {
    const root = process.argv[3];
    if (!root) {
      process.stderr.write("usage: adr014-anti-mock-guard.mjs tree <dir>\n");
      process.exit(2);
    }
    process.stdout.write(`${JSON.stringify(scanTree(root))}\n`);
    return;
  }
  if (mode === "batch") {
    const input = JSON.parse(readStdin());
    const result = {
      markers: (input.markers || []).map((text) => analyze(text).markers),
      gates: (input.gates || []).map((text) => analyzeGateSnippet(text)),
    };
    process.stdout.write(`${JSON.stringify(result)}\n`);
    return;
  }
  process.stderr.write(`unknown mode: ${mode}\n`);
  process.exit(2);
}

main();
