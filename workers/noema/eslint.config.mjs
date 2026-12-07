import tseslint from "typescript-eslint";

const noVoidSilencer = {
  selector: "ExpressionStatement > UnaryExpression[operator='void'][argument.type='Identifier']",
  message:
    "Don't silence an unused name with `void x;`. Delete the unused variable or parameter, and drop it at the call sites.",
};

const noLocalGuards = {
  selector: ":matches(FunctionDeclaration, VariableDeclarator)[id.name=/^(isPlainObject|clamp01)$/]",
  message: "Import isPlainObject and clamp01 from src/guards.ts instead of defining a local copy.",
};

export default [
  {
    ignores: ["public/**", "node_modules/**", ".wrangler/**", "worker-configuration.d.ts"],
  },
  {
    files: ["src/**/*.ts", "test/**/*.ts", "scripts/**/*.{js,mjs,cjs,ts}", "*.ts"],
    languageOptions: {
      parser: tseslint.parser,
      ecmaVersion: "latest",
      sourceType: "module",
    },
    linterOptions: {
      reportUnusedDisableDirectives: "off",
    },
    rules: {
      "no-restricted-syntax": ["error", noVoidSilencer, noLocalGuards],
    },
  },
  {
    files: ["src/guards.ts"],
    rules: {
      "no-restricted-syntax": ["error", noVoidSilencer],
    },
  },
];
