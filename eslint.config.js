import js from "@eslint/js";
import eslintPluginPrettier from "eslint-plugin-prettier/recommended";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "dist",
      "**/.venv/**",
      ".venv-agents/**",
      "backend/engine/**", // Python e recursos versionados: fora do analisador JS.
      "editor/**", // O editor distribuído executa seu próprio lint e configuração.
      "experiments/**", // Evidências congeladas; não são o frontend ativo.
      "delivery/**/evidence/**", // Snapshots acadêmicos imutáveis.
      ".output",
      ".vinxi",
      "runtime/**",
      "previous/**",
      ".pytest_cache/**",
      "academic/**", // Aplicação anterior em Python; testes Python são separados.
    ],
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
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "server-only",
              message:
                "TanStack Start does not use the Next.js `server-only` package. Rename the module to `*.server.ts` or mark it with `@tanstack/react-start/server-only`.",
            },
          ],
        },
      ],
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
    },
  },
  eslintPluginPrettier,
);
