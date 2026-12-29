import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";
import prettier from "eslint-config-prettier";

export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "**/node_modules/**",
      "**/coverage/**",
      "data/**",
      "target/**",
      "tools/parity/golden/**",
      "**/drizzle/meta/**",
    ],
  },
  js.configs.recommended,
  {
    files: ["**/*.{js,mjs,cjs}"],
    languageOptions: {
      globals: globals.node,
    },
  },
  {
    files: ["**/*.{ts,tsx,mts,cts}"],
    extends: [...tseslint.configs.recommended],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: "module",
      parserOptions: {
        projectService: {
          allowDefaultProject: ["tools/parity/*.ts"],
        },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
        },
      ],
      "@typescript-eslint/consistent-type-imports": [
        "error",
        { prefer: "type-imports", fixStyle: "separate-type-imports" },
      ],
      "@typescript-eslint/no-explicit-any": "error",
      "no-console": ["warn", { allow: ["warn", "error"] }],
      eqeqeq: ["error", "always", { null: "ignore" }],
      "prefer-const": "error",
    },
  },
  {
    files: ["packages/web/**/*.{ts,tsx,js,mjs}"],
    ignores: ["**/*.config.{ts,js,mjs}"],
    languageOptions: {
      globals: globals.browser,
    },
  },
  {
    files: [
      "**/*.config.{ts,js,mjs}",
      "**/scripts/**/*.ts",
      "**/src/cli/**/*.ts",
      "**/src/main.ts",
      "**/src/db/migrate.ts",
      "**/src/db/reset.ts",
      "tools/**/*.ts",
    ],
    rules: {
      "no-console": "off",
    },
  },
  prettier,
);
