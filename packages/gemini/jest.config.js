/**
 * Jest config for @mindos/gemini.
 *
 * Covers the pure logic that sits between our code and the model: schema
 * sanitisation (an unsupported keyword fails the whole turn, not one tool),
 * rate budgeting, and error classification. All three are exercised only under
 * conditions that are hard to reproduce against the live API — a 429, a hostile
 * MCP schema — which is exactly why they are unit tested.
 */
/** @type {import('jest').Config} */
module.exports = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: 'src',
  testRegex: '.*\\.spec\\.ts$',
  transform: {
    '^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/../tsconfig.json' }],
  },
  collectCoverageFrom: ['**/*.ts', '!**/*.spec.ts', '!index.ts'],
  coverageDirectory: '../coverage',
  testEnvironment: 'node',
};
