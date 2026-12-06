import tseslint from "typescript-eslint";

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
      "no-restricted-syntax": [
        "error",
        {
          selector: "ExpressionStatement > UnaryExpression[operator='void'][argument.type='Identifier']",
          message:
            "Don't silence an unused name with `void x;`. Delete the unused variable or parameter, and drop it at the call sites.",
        },
      ],
    },
  },
];
