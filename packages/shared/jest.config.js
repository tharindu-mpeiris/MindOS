/**
 * Jest config for @mindos/shared.
 *
 * Covers the pure domain logic that both the API and the worker consume —
 * memory extraction parsing and dedup decisions. Both make judgements about
 * user data (what to store, what to overwrite), so they are worth testing at
 * the source rather than once per consumer.
 */
/** @type {import('jest').Config} */
module.exports = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: 'src',
  testRegex: '.*\\.spec\\.ts$',
  transform: {
    '^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/../tsconfig.json' }],
  },
  collectCoverageFrom: ['domain/**/*.ts', '!**/*.spec.ts'],
  coverageDirectory: '../coverage',
  testEnvironment: 'node',
};
