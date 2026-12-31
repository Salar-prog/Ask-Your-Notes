import js from "@eslint/js";
import globals from "globals";
export default [
  { ignores: ["dist/**", "embarko/**", "playwright-report/**", "test-results/**"] },
  js.configs.recommended,
  { files: ["**/*.mjs"], ignores: ["public/**"], languageOptions: { globals: globals.node } },
  { files: ["public/**/*.mjs"], languageOptions: { globals: globals.browser } },
  {
    rules: {
      "no-unused-vars": ["error", { caughtErrors: "none" }],
      "no-constant-binary-expression": "error",
      "no-duplicate-imports": "error"
    }
  }
];
