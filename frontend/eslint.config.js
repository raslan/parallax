import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";
import eslintConfigPrettier from "eslint-config-prettier";
import eslintComments from "@eslint-community/eslint-plugin-eslint-comments";

export default tseslint.config(
  { ignores: ["dist"] },
  {
    // A suppression has to say why, name the rules it silences, and still be needed.
    files: ["**/*.{ts,tsx}"],
    plugins: { "@eslint-community/eslint-comments": eslintComments },
    linterOptions: { reportUnusedDisableDirectives: "error" },
    rules: {
      "@eslint-community/eslint-comments/require-description": "error",
      "@eslint-community/eslint-comments/no-unlimited-disable": "error",
      "@eslint-community/eslint-comments/disable-enable-pair": "error",
    },
  },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  },
  {
    // Rules that need type information, so they can see which calls return a promise.
    // `**/` because the commit hook runs ESLint from the repo root, where a bare `src/` would not match.
    files: ["**/src/**/*.{ts,tsx}"],
    // useScrollMargin.test.tsx shares its name with a .ts test, so TypeScript leaves it out of the project.
    ignores: ["**/src/components/ui/**", "**/src/hooks/useScrollMargin.test.tsx"],
    languageOptions: {
      parserOptions: { project: ["./tsconfig.app.json"], tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      "@typescript-eslint/no-floating-promises": "error",
      // An async handler passed as an attribute (onClick) is fine in React; anywhere else it is not.
      "@typescript-eslint/no-misused-promises": [
        "error",
        { checksVoidReturn: { attributes: false } },
      ],
      // A `default` counts: these switches pick a few cases out of a union on purpose.
      "@typescript-eslint/switch-exhaustiveness-check": [
        "error",
        { considerDefaultExhaustiveForUnions: true },
      ],
      "@typescript-eslint/consistent-type-imports": ["error", { disallowTypeAnnotations: false }],
      "@typescript-eslint/ban-ts-comment": [
        "error",
        { "ts-expect-error": "allow-with-description", "ts-ignore": true, "ts-nocheck": true },
      ],
      eqeqeq: ["error", "always", { null: "ignore" }],
    },
  },
  {
    // Size limits (Mechanical 7.1), set above what the best code here needs. What already exceeds
    // them is in eslint-suppressions.json, so only new or growing code fails.
    files: ["**/src/**/*.{ts,tsx}"],
    ignores: ["**/src/components/ui/**", "**/*.test.{ts,tsx}", "**/src/test-setup.ts"],
    rules: {
      complexity: ["error", 20],
      "max-depth": ["error", 4],
      "max-params": ["error", 6],
      "max-lines": ["error", { max: 600, skipBlankLines: true, skipComments: true }],
      "max-lines-per-function": ["error", { max: 200, skipBlankLines: true, skipComments: true }],
    },
  },
  // Import direction. Pages own state and fetching, components take props, hooks and lib sit below
  // them. A type import may point up (a shape is not a dependency); a value import may not.
  {
    files: ["**/src/lib/**/*.{ts,tsx}"],
    ignores: ["**/*.test.{ts,tsx}"],
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/components/*", "@/pages/*", "@/hooks/*"],
              allowTypeImports: true,
              message:
                "lib is below components, hooks and pages: move the shared code down into lib.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["**/src/hooks/**/*.{ts,tsx}"],
    ignores: ["**/*.test.{ts,tsx}"],
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/components/*", "@/pages/*"],
              allowTypeImports: true,
              message: "A hook is below components and pages: move what it needs into lib.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["**/src/components/**/*.{ts,tsx}"],
    ignores: ["**/*.test.{ts,tsx}"],
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/pages/*"],
              message: "A component is props in, callbacks out: it never imports a page.",
            },
          ],
        },
      ],
    },
  },
  {
    // Downloads and Galleries share only downloads-common (docs/agent/areas/downloads.md).
    files: ["**/src/components/downloads/**/*.{ts,tsx}", "**/src/pages/Downloads.tsx"],
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/components/galleries/*", "@/pages/Galleries"],
              message: "Downloads and Galleries do not import each other.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["**/src/components/galleries/**/*.{ts,tsx}", "**/src/pages/Galleries.tsx"],
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/components/downloads/*", "@/pages/Downloads"],
              message: "Downloads and Galleries do not import each other.",
            },
          ],
        },
      ],
    },
  },
  {
    // The two halves are independent (root CLAUDE.md): never read or mirror the other's files.
    files: ["**/src/**/*.{ts,tsx}"],
    ignores: ["**/src/components/ui/**"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "Literal[value=/(^|[\\s'\"`/.])backend\\//]",
          message:
            "The frontend never reads the backend's files; fetch what it needs from the API.",
        },
      ],
    },
  },
  { files: ["scripts/**/*.ts"], languageOptions: { globals: globals.node } },
  eslintConfigPrettier,
);
