#!/usr/bin/env node
/**
 * ADR-014 anti-mock guard: TypeScript AST scan of Worker sources.
 *
 * Finds (1) synthetic role-proxy / static-subset / mock-oracle markers and
 * (2) export/redaction flags pinned to a constant-true or always-truthy expression
 * (including indirect variables, constant-returning helpers, getters, template literals,
 * logical assignments, and Object.defineProperty).
 * Fails closed (non-zero exit) on syntax diagnostics and unreadable directories/files.
 * Comments are ignored by the parser. Invoked by
 * tests/test_adr014_anti_mock_guard.py (blocking in the offline pytest job).
 */
import { createRequire } from "node:module";
import { readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { extname, join, relative } from "node:path";

const ts = createRequire(import.meta.url)("typescript");

const GATE_COMPACT = new Set(["exportready", "redactionverified"]);
const SCAN_EXTS = new Set([".ts", ".tsx", ".mts", ".cts", ".mjs", ".cjs", ".js"]);
const TEST_DIRS = new Set(["test", "tests", "__tests__"]);
const TEST_FILE = /\.(test|spec)\.(ts|tsx|mts|cts|js|mjs|cjs)$/;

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
  if (
    c.includes("mockrole") ||
    c.includes("fakerole") ||
    c.includes("stubrole") ||
    c.includes("dummyrole") ||
    c.includes("syntheticrole") ||
    c.includes("placeholderrole")
  ) {
    return "mock_role_metrics";
  }
  if (
    c.includes("fakelab") ||
    c.includes("mocklab") ||
    c.includes("stublab") ||
    c.includes("dummylab") ||
    c.includes("syntheticlab")
  ) {
    return "fake_lab_result";
  }
  if (
    c.includes("syntheticproxy") ||
    c.includes("fakeoracle") ||
    c.includes("mockoracle") ||
    c.includes("stuboracle") ||
    c.includes("dummyoracle") ||
    c.includes("proxyoracle") ||
    c.includes("syntheticoracle") ||
    c.includes("fallbackoracle") ||
    c.includes("hardcodedoracle") ||
    c.includes("dummyproxy") ||
    c.includes("mockproxy") ||
    c.includes("fakeproxy") ||
    c.includes("stubproxy") ||
    c.includes("proxyscore")
  ) {
    return "synthetic_oracle";
  }
  if (
    c.includes("mockexperiment") ||
    c.includes("fakeexperiment") ||
    c.includes("stubexperiment") ||
    c.includes("mocktrial") ||
    c.includes("faketrial") ||
    c.includes("stubtrial") ||
    c.includes("mockcounterfactual") ||
    c.includes("fakecounterfactual") ||
    c.includes("stubcounterfactual")
  ) {
    return "mock_experiment_shortcut";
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
  if (ts.isTemplateExpression(node)) {
    let out = node.head.text;
    for (const span of node.templateSpans) {
      const part = foldedString(span.expression);
      if (part === null) return null;
      out += part + span.literal.text;
    }
    return out;
  }
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = foldedString(node.left);
    const right = foldedString(node.right);
    if (left !== null && right !== null) return left + right;
  }
  return null;
}

function foldedPrimitive(node, env) {
  node = unwrap(node);
  if (node.kind === ts.SyntaxKind.TrueKeyword) return { ok: true, value: true };
  if (node.kind === ts.SyntaxKind.FalseKeyword) return { ok: true, value: false };
  if (node.kind === ts.SyntaxKind.NullKeyword) return { ok: true, value: null };
  if (node.kind === ts.SyntaxKind.UndefinedKeyword || (ts.isIdentifier(node) && node.text === "undefined")) {
    return { ok: true, value: undefined };
  }
  if (ts.isNumericLiteral(node)) return { ok: true, value: Number(node.text) };
  if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(node.operand)) {
    return { ok: true, value: -Number(node.operand.text) };
  }
  const str = foldedString(node);
  if (str !== null) return { ok: true, value: str };
  if (ts.isIdentifier(node) && env && env.has(node.text)) {
    const bound = env.get(node.text);
    if (typeof bound === "boolean") return { ok: true, value: bound };
  }
  return { ok: false, value: undefined };
}

function evaluateConstantComparison(node, env) {
  if (!ts.isBinaryExpression(node)) return null;
  const op = node.operatorToken.kind;
  const ops = new Set([
    ts.SyntaxKind.EqualsEqualsEqualsToken,
    ts.SyntaxKind.EqualsEqualsToken,
    ts.SyntaxKind.ExclamationEqualsEqualsToken,
    ts.SyntaxKind.ExclamationEqualsToken,
    ts.SyntaxKind.GreaterThanToken,
    ts.SyntaxKind.GreaterThanEqualsToken,
    ts.SyntaxKind.LessThanToken,
    ts.SyntaxKind.LessThanEqualsToken,
  ]);
  if (!ops.has(op)) return null;
  const left = foldedPrimitive(node.left, env);
  const right = foldedPrimitive(node.right, env);
  if (!left.ok || !right.ok) return null;
  switch (op) {
    case ts.SyntaxKind.EqualsEqualsEqualsToken: return left.value === right.value;
    case ts.SyntaxKind.EqualsEqualsToken: return left.value == right.value;
    case ts.SyntaxKind.ExclamationEqualsEqualsToken: return left.value !== right.value;
    case ts.SyntaxKind.ExclamationEqualsToken: return left.value != right.value;
    case ts.SyntaxKind.GreaterThanToken: return left.value > right.value;
    case ts.SyntaxKind.GreaterThanEqualsToken: return left.value >= right.value;
    case ts.SyntaxKind.LessThanToken: return left.value < right.value;
    case ts.SyntaxKind.LessThanEqualsToken: return left.value <= right.value;
    default: return null;
  }
}

function blockAlwaysReturnsConstantTrue(block, env, fnEnv) {
  let hasReturn = false;
  let allTrue = true;
  function scan(node) {
    if (!allTrue) return;
    // Do not descend into nested functions when scanning returns of this function.
    if (ts.isFunctionLike(node) && node !== block) return;
    if (ts.isReturnStatement(node)) {
      hasReturn = true;
      if (!node.expression || !isConstantTrue(node.expression, env, fnEnv)) {
        allTrue = false;
      }
      return;
    }
    ts.forEachChild(node, scan);
  }
  scan(block);
  if (!hasReturn || !allTrue) return false;
  // Ensure the block cannot fall through to implicit undefined:
  // the last statement must be a return statement or an if/else where both branches terminate in return.
  function guaranteedReturn(stmt) {
    if (!stmt) return false;
    if (ts.isReturnStatement(stmt)) return true;
    if (ts.isBlock(stmt)) return stmt.statements.length > 0 && guaranteedReturn(stmt.statements[stmt.statements.length - 1]);
    if (ts.isIfStatement(stmt)) {
      return Boolean(stmt.elseStatement) && guaranteedReturn(stmt.thenStatement) && guaranteedReturn(stmt.elseStatement);
    }
    return false;
  }
  return block.statements.length > 0 && guaranteedReturn(block.statements[block.statements.length - 1]);
}

function functionReturnsConstantTrue(fnNode, env, fnEnv) {
  if (!fnNode || !fnNode.body) return false;
  const innerEnv = new Map(env);
  for (const param of fnNode.parameters || []) {
    if (ts.isIdentifier(param.name)) innerEnv.delete(param.name.text);
  }
  if (!ts.isBlock(fnNode.body)) {
    return isConstantTrue(fnNode.body, innerEnv, fnEnv);
  }
  return blockAlwaysReturnsConstantTrue(fnNode.body, innerEnv, fnEnv);
}

function isConstantFalsy(node, env, fnEnv) {
  node = unwrap(node);
  if (node.kind === ts.SyntaxKind.FalseKeyword || node.kind === ts.SyntaxKind.NullKeyword) return true;
  if (node.kind === ts.SyntaxKind.UndefinedKeyword) return true;
  if (ts.isIdentifier(node) && node.text === "undefined") return true;
  if (ts.isIdentifier(node) && env && env.get(node.text) === false) return true;
  if (ts.isNumericLiteral(node) && Number(node.text) === 0) return true;
  if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && node.text === "") {
    return true;
  }
  if (ts.isVoidExpression(node)) return true;
  if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken) {
    return isConstantTrue(node.operand, env, fnEnv);
  }
  if (
    ts.isCallExpression(node) &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === "Boolean" &&
    node.arguments.length === 1
  ) {
    return isConstantFalsy(node.arguments[0], env, fnEnv);
  }
  const cmp = evaluateConstantComparison(node, env);
  if (cmp === false) return true;
  if (ts.isBinaryExpression(node)) {
    const op = node.operatorToken.kind;
    if (op === ts.SyntaxKind.CommaToken) {
      return isConstantFalsy(node.right, env, fnEnv);
    }
    if (op === ts.SyntaxKind.AmpersandAmpersandToken) {
      return isConstantFalsy(node.left, env, fnEnv) || isConstantFalsy(node.right, env, fnEnv);
    }
    if (op === ts.SyntaxKind.BarBarToken) {
      return isConstantFalsy(node.left, env, fnEnv) && isConstantFalsy(node.right, env, fnEnv);
    }
  }
  if (ts.isConditionalExpression(node)) {
    if (isConstantTrue(node.condition, env, fnEnv)) return isConstantFalsy(node.whenTrue, env, fnEnv);
    if (isConstantFalsy(node.condition, env, fnEnv)) return isConstantFalsy(node.whenFalse, env, fnEnv);
    return isConstantFalsy(node.whenTrue, env, fnEnv) && isConstantFalsy(node.whenFalse, env, fnEnv);
  }
  return false;
}

function isAlwaysTruthy(node, env, fnEnv) {
  node = unwrap(node);
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (ts.isNumericLiteral(node) && Number(node.text) !== 0) return true;
  if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && node.text.length > 0) {
    return true;
  }
  // A template literal containing any non-empty static text is always a non-empty (truthy) string.
  if (ts.isTemplateExpression(node)) {
    if (node.head.text.length > 0) return true;
    if (node.templateSpans.some((span) => span.literal.text.length > 0)) return true;
    const folded = foldedString(node);
    if (folded !== null && folded.length > 0) return true;
  }
  if (ts.isTypeOfExpression(node)) return true;
  if (ts.isArrayLiteralExpression(node) || ts.isObjectLiteralExpression(node)) return true;
  if (ts.isNewExpression(node)) return true;
  if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) return true;
  if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken) {
    return isConstantFalsy(node.operand, env, fnEnv);
  }
  if (ts.isIdentifier(node) && env && env.get(node.text) === true) return true;
  if (ts.isCallExpression(node)) {
    const callee = unwrap(node.expression);
    // Direct IIFE: (() => true)() or (function() { return true; })()
    if (ts.isArrowFunction(callee) || ts.isFunctionExpression(callee)) {
      if (functionReturnsConstantTrue(callee, env, fnEnv)) return true;
    }
    // Call to locally bound constant-true function: alwaysReady()
    if (ts.isIdentifier(callee) && fnEnv && fnEnv.get(callee.text) === true) {
      return true;
    }
    // JSON.parse("true") / JSON.parse("1")
    if (
      ts.isPropertyAccessExpression(callee) &&
      ts.isIdentifier(callee.expression) &&
      callee.expression.text === "JSON" &&
      callee.name.text === "parse" &&
      node.arguments.length === 1
    ) {
      const argStr = foldedString(node.arguments[0]);
      if (argStr !== null) {
        try {
          if (Boolean(JSON.parse(argStr))) return true;
        } catch {
          // ignore non-JSON
        }
      }
    }
    if (ts.isPropertyAccessExpression(callee) && callee.name.text === "valueOf") {
      return isAlwaysTruthy(callee.expression, env, fnEnv);
    }
  }
  return false;
}

function isBooleanCallTrue(node, env, fnEnv) {
  node = unwrap(node);
  return (
    ts.isCallExpression(node) &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === "Boolean" &&
    node.arguments.length === 1 &&
    isConstantTrue(node.arguments[0], env, fnEnv)
  );
}

function isConstantTrue(node, env, fnEnv) {
  node = unwrap(node);
  if (isAlwaysTruthy(node, env, fnEnv) || isBooleanCallTrue(node, env, fnEnv)) return true;
  const cmp = evaluateConstantComparison(node, env);
  if (cmp === true) return true;
  if (ts.isBinaryExpression(node)) {
    const op = node.operatorToken.kind;
    if (op === ts.SyntaxKind.CommaToken) {
      return isConstantTrue(node.right, env, fnEnv);
    }
    if (op === ts.SyntaxKind.BarBarToken) {
      return isConstantTrue(node.left, env, fnEnv) || isConstantTrue(node.right, env, fnEnv);
    }
    if (op === ts.SyntaxKind.QuestionQuestionToken) {
      return isConstantTrue(node.right, env, fnEnv) || isAlwaysTruthy(node.left, env, fnEnv);
    }
    if (op === ts.SyntaxKind.AmpersandAmpersandToken) {
      return isConstantTrue(node.left, env, fnEnv) && isConstantTrue(node.right, env, fnEnv);
    }
  }
  if (ts.isConditionalExpression(node)) {
    if (isConstantTrue(node.condition, env, fnEnv)) return isConstantTrue(node.whenTrue, env, fnEnv);
    if (isConstantFalsy(node.condition, env, fnEnv)) return isConstantTrue(node.whenFalse, env, fnEnv);
    return isConstantTrue(node.whenTrue, env, fnEnv) && isConstantTrue(node.whenFalse, env, fnEnv);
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

const ASSIGN_OPS = new Set([
  ts.SyntaxKind.EqualsToken,
  ts.SyntaxKind.PlusEqualsToken,
  ts.SyntaxKind.MinusEqualsToken,
  ts.SyntaxKind.AsteriskEqualsToken,
  ts.SyntaxKind.SlashEqualsToken,
  ts.SyntaxKind.PercentEqualsToken,
  ts.SyntaxKind.AmpersandAmpersandEqualsToken,
  ts.SyntaxKind.BarBarEqualsToken,
  ts.SyntaxKind.QuestionQuestionEqualsToken,
  ts.SyntaxKind.AmpersandEqualsToken,
  ts.SyntaxKind.BarEqualsToken,
  ts.SyntaxKind.CaretEqualsToken,
]);

function collectReassignedNames(sf) {
  const reassigned = new Set();
  function markTarget(target) {
    target = unwrap(target);
    if (ts.isIdentifier(target)) {
      reassigned.add(target.text);
    } else if (ts.isObjectLiteralExpression(target)) {
      for (const prop of target.properties) {
        if (ts.isShorthandPropertyAssignment(prop)) reassigned.add(prop.name.text);
        else if (ts.isPropertyAssignment(prop)) markTarget(prop.initializer);
        else if (ts.isSpreadAssignment(prop)) markTarget(prop.expression);
      }
    } else if (ts.isArrayLiteralExpression(target)) {
      for (const el of target.elements) markTarget(el);
    }
  }
  function walk(node) {
    if (ts.isBinaryExpression(node) && ASSIGN_OPS.has(node.operatorToken.kind)) {
      markTarget(node.left);
    } else if (
      (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
      (node.operator === ts.SyntaxKind.PlusPlusToken || node.operator === ts.SyntaxKind.MinusMinusToken)
    ) {
      markTarget(node.operand);
    } else if (ts.isForInStatement(node) || ts.isForOfStatement(node)) {
      if (!ts.isVariableDeclarationList(node.initializer)) markTarget(node.initializer);
    }
    ts.forEachChild(node, walk);
  }
  walk(sf);
  return reassigned;
}

function analyze(text, fileName = "snippet.ts") {
  const sf = parse(text, fileName);
  const parseErrors = (sf.parseDiagnostics || []).map((diag) => {
    const pos = typeof diag.start === "number" ? diag.start : 0;
    const line = sf.getLineAndCharacterOfPosition(pos).line + 1;
    const message = ts.flattenDiagnosticMessageText(diag.messageText, " ");
    return { line, message };
  });
  const reassigned = collectReassignedNames(sf);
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

  function inspectDefineProperty(callNode, env, fnEnv) {
    const callee = unwrap(callNode.expression);
    if (
      !ts.isPropertyAccessExpression(callee) ||
      !ts.isIdentifier(callee.expression) ||
      callee.expression.text !== "Object" ||
      callee.name.text !== "defineProperty" ||
      callNode.arguments.length < 3
    ) {
      return;
    }
    const propName = foldedString(callNode.arguments[1]);
    if (!isGateName(propName)) return;
    const desc = unwrap(callNode.arguments[2]);
    if (!ts.isObjectLiteralExpression(desc)) return;
    for (const prop of desc.properties) {
      if (ts.isPropertyAssignment(prop)) {
        const key = staticNameOf(prop.name);
        if (key === "value" && isConstantTrue(prop.initializer, env, fnEnv)) {
          addGate(prop);
        } else if (key === "get") {
          const getter = unwrap(prop.initializer);
          if ((ts.isArrowFunction(getter) || ts.isFunctionExpression(getter)) && functionReturnsConstantTrue(getter, env, fnEnv)) {
            addGate(prop);
          } else if (ts.isIdentifier(getter) && fnEnv.get(getter.text) === true) {
            addGate(prop);
          }
        }
      } else if (ts.isMethodDeclaration(prop) && staticNameOf(prop.name) === "get") {
        if (functionReturnsConstantTrue(prop, env, fnEnv)) addGate(prop);
      }
    }
  }

  function visit(node, env, fnEnv) {
    if (ts.isIdentifier(node) || ts.isPrivateIdentifier(node)) considerName(node.text, node);
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) considerName(node.text, node);
    if (ts.isTemplateExpression(node) || (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken)) {
      const folded = foldedString(node);
      if (folded !== null) considerName(folded, node);
    }

    if (ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) {
      const name = staticNameOf(node.name);
      if (isGateName(name)) {
        const value = ts.isShorthandPropertyAssignment(node) ? node.name : node.initializer;
        if (isConstantTrue(value, env, fnEnv)) addGate(node);
      }
    } else if (ts.isGetAccessorDeclaration(node)) {
      const name = staticNameOf(node.name);
      if (isGateName(name) && functionReturnsConstantTrue(node, env, fnEnv)) {
        addGate(node);
      }
    } else if (ts.isPropertyDeclaration(node) || ts.isPropertySignature(node) || ts.isParameter(node)) {
      const name = staticNameOf(node.name);
      if (isGateName(name) && node.initializer && isConstantTrue(node.initializer, env, fnEnv)) {
        addGate(node);
      }
    } else if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      if (node.initializer && isGateName(node.name.text) && isConstantTrue(node.initializer, env, fnEnv)) {
        addGate(node);
      }
    } else if (
      ts.isBinaryExpression(node) &&
      (node.operatorToken.kind === ts.SyntaxKind.EqualsToken ||
        node.operatorToken.kind === ts.SyntaxKind.BarBarEqualsToken ||
        node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionEqualsToken)
    ) {
      if (gateNameFromLvalue(node.left) && isConstantTrue(node.right, env, fnEnv)) addGate(node);
    } else if (ts.isLabeledStatement(node) && isGateName(node.label.text)) {
      const stmt = node.statement;
      const expr = ts.isExpressionStatement(stmt) ? stmt.expression : null;
      if (expr && isConstantTrue(expr, env, fnEnv)) addGate(node);
    } else if (ts.isCallExpression(node)) {
      inspectDefineProperty(node, env, fnEnv);
    }

    const scoped = opensScope(node);
    const childEnv = scoped ? new Map(env) : env;
    const childFnEnv = scoped ? new Map(fnEnv) : fnEnv;

    if (ts.isFunctionLike(node)) {
      for (const param of node.parameters) {
        if (ts.isIdentifier(param.name)) {
          // Parameters are runtime inputs and shadow outer const bindings unless defaulted to constant true.
          if (!isGateName(param.name.text) && param.initializer && isConstantTrue(param.initializer, env, fnEnv)) {
            childEnv.set(param.name.text, true);
          } else {
            childEnv.delete(param.name.text);
          }
          childFnEnv.delete(param.name.text);
        }
      }
    }

    // Hoist function declarations in this scope so calls before declaration see constant-true helpers.
    if (scoped) {
      ts.forEachChild(node, (child) => {
        if (ts.isFunctionDeclaration(child) && child.name && ts.isIdentifier(child.name)) {
          if (functionReturnsConstantTrue(child, childEnv, childFnEnv)) {
            childFnEnv.set(child.name.text, true);
          } else {
            childFnEnv.delete(child.name.text);
          }
        }
      });
    }

    // Bind const (and never-reassigned let/var) names in this scope in source order,
    // then visit initializers against the env as it grows.
    ts.forEachChild(node, (child) => {
      if (
        (ts.isVariableStatement(child) || ts.isVariableDeclarationList(child)) &&
        scoped
      ) {
        const decls = ts.isVariableStatement(child)
          ? child.declarationList
          : child;
        const isConst = (decls.flags & ts.NodeFlags.Const) !== 0;
        for (const decl of decls.declarations) {
          if (!ts.isIdentifier(decl.name)) continue;
          const varName = decl.name.text;
          const effectivelyConst = isConst || !reassigned.has(varName);
          if (!effectivelyConst) {
            childEnv.delete(varName);
            childFnEnv.delete(varName);
            continue;
          }
          if (!isGateName(varName)) {
            const init = decl.initializer ? unwrap(decl.initializer) : null;
            if (init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init))) {
              if (functionReturnsConstantTrue(init, childEnv, childFnEnv)) {
                childFnEnv.set(varName, true);
              } else {
                childFnEnv.delete(varName);
              }
              childEnv.delete(varName);
            } else if (decl.initializer && isConstantTrue(decl.initializer, childEnv, childFnEnv)) {
              childEnv.set(varName, true);
              childFnEnv.delete(varName);
            } else if (decl.initializer && isConstantFalsy(decl.initializer, childEnv, childFnEnv)) {
              childEnv.set(varName, false);
              childFnEnv.delete(varName);
            } else {
              childEnv.delete(varName);
              childFnEnv.delete(varName);
            }
          }
        }
      }
      visit(child, childEnv, childFnEnv);
    });
  }

  visit(sf, new Map(), new Map());
  return { markers, gates, parseErrors };
}

function shouldScan(root, absPath) {
  const rel = relative(root, absPath);
  const parts = rel.split(/[\\/]/);
  // Do NOT skip nested node_modules inside Worker src/ (#1029).
  if (rel.endsWith(".d.ts") || rel.endsWith(".d.mts") || rel.endsWith(".d.cts")) return false;
  const ext = extname(rel);
  if (!SCAN_EXTS.has(ext)) return false;
  const inTestDir = parts.some((p) => TEST_DIRS.has(p));
  if (inTestDir && TEST_FILE.test(rel)) return false;
  return true;
}

function listFiles(root) {
  const out = [];
  const ioErrors = [];
  const visitedDirs = new Set();
  try {
    visitedDirs.add(realpathSync(root));
  } catch (err) {
    ioErrors.push(`.: unreadable root directory: ${err?.code || err?.message || String(err)}`);
    return { files: out, ioErrors };
  }
  function walk(dir) {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch (err) {
      const rel = relative(root, dir).replaceAll("\\", "/") || ".";
      ioErrors.push(`${rel}: unreadable directory: ${err?.code || err?.message || String(err)}`);
      return;
    }
    for (const entry of entries) {
      const abs = join(dir, entry.name);
      const rel = relative(root, abs).replaceAll("\\", "/");
      let isDir = entry.isDirectory();
      let isFile = entry.isFile();
      if (entry.isSymbolicLink()) {
        try {
          const st = statSync(abs);
          isDir = st.isDirectory();
          isFile = st.isFile();
        } catch (err) {
          ioErrors.push(`${rel}: unreadable symlink: ${err?.code || err?.message || String(err)}`);
          continue;
        }
      }
      if (isDir) {
        let real;
        try {
          real = realpathSync(abs);
        } catch (err) {
          ioErrors.push(`${rel}: unreadable directory realpath: ${err?.code || err?.message || String(err)}`);
          continue;
        }
        if (visitedDirs.has(real)) continue;
        visitedDirs.add(real);
        walk(abs);
      } else if (isFile && shouldScan(root, abs)) {
        out.push(abs);
      }
    }
  }
  walk(root);
  out.sort();
  return { files: out, ioErrors };
}

function scanTree(root) {
  const { files, ioErrors } = listFiles(root);
  const findings = [...ioErrors];
  const parseErrors = [];
  for (const abs of files) {
    const rel = relative(root, abs).replaceAll("\\", "/");
    let text;
    try {
      text = readFileSync(abs, "utf8");
    } catch (err) {
      const msg = `${rel}: unreadable file: ${err?.code || err?.message || String(err)}`;
      ioErrors.push(msg);
      findings.push(msg);
      continue;
    }
    const analysis = analyze(text, abs);
    for (const err of analysis.parseErrors) {
      const finding = `${rel}:${err.line}: syntax diagnostic: ${err.message}`;
      findings.push(finding);
      parseErrors.push(finding);
    }
    for (const hit of analysis.markers) findings.push(`${rel}:${hit.line}: mock marker ${hit.kind}`);
    for (const hit of analysis.gates) findings.push(`${rel}:${hit.line}: constant-true export gate flag`);
  }
  return {
    files: files.map((abs) => relative(root, abs).replaceAll("\\", "/")),
    findings,
    parseErrors,
    ioErrors,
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
    const result = scanTree(root);
    process.stdout.write(`${JSON.stringify(result)}\n`);
    if (result.parseErrors.length > 0 || result.ioErrors.length > 0) {
      process.exit(1);
    }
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
