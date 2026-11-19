// Catches missing imports, undefined names and shadowed props before they reach a phone.
const globals = require('globals');
const react = require('eslint-plugin-react');
const hooks = require('eslint-plugin-react-hooks');

module.exports = [
  { ignores: ['node_modules/', 'ios/', 'android/', 'dist*/', 'sync-worker/node_modules/', 'src/data/'] },
  {
    files: ['**/*.{js,mjs}'],
    plugins: { react, 'react-hooks': hooks },
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      parserOptions: { ecmaFeatures: { jsx: true } },
      globals: { ...globals.node, ...globals.browser, __DEV__: 'readonly' },
    },
    settings: { react: { version: 'detect' } },
    rules: {
      'no-undef': 'error',
      'no-unused-vars': ['error', { args: 'none', ignoreRestSiblings: true, caughtErrors: 'none' }],
      'no-shadow': ['error', { builtinGlobals: false }],
      'no-dupe-keys': 'error',
      'no-redeclare': 'error',
      'react/jsx-no-undef': 'error',
      'react/jsx-uses-vars': 'error',
      'react/jsx-uses-react': 'error',
      'react/jsx-key': 'error',
      'react-hooks/rules-of-hooks': 'error',
    },
  },
];
