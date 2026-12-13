// eslint.config.js
import eslintPluginImport from "eslint-plugin-import";
import globals from "globals";

export default [
  {
    files: ["**/*.js"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module", // Tukee ECMAScript-moduuleita
      // Node's built-ins: console, process, timers, Buffer, URL...
      globals: globals.node,
    },
    rules: {
      // Long prompt strings and comments are allowed; code is wrapped at 80.
      "max-len": ["error", {
        code: 80,
        ignoreStrings: true,
        ignoreTemplateLiterals: true,
        ignoreComments: true,
        ignoreUrls: true,
      }],
      "semi": "error",
      "prefer-const": "error",
      "no-undef": "error",
      "no-unused-vars": "warn",
      "no-console": ["warn", { allow: ["log", "warn", "error"] }],
    },
    plugins: {
      import: eslintPluginImport,
    },
  },
];