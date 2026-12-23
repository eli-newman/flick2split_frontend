// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require("eslint-config-expo/flat");

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ["dist/*"],
  },
  {
    files: ["**/__tests__/**", "**/*.test.js", "**/*.test.jsx"],
    languageOptions: {
      globals: { describe: "readonly", test: "readonly", it: "readonly", expect: "readonly", beforeEach: "readonly", afterEach: "readonly", jest: "readonly" },
    },
  },
]);
