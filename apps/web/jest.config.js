/**
 * Jest config for @mindos/web.
 *
 * Scoped to framework-free logic in `src/lib` — the pieces that decide product
 * behaviour without a DOM. Right now that is the speech queue, whose sentence
 * chunking determines whether the assistant starts speaking mid-generation or
 * waits for the last token. Components are verified in the browser preview
 * instead; a jsdom render adds a dependency surface without catching the
 * things that actually break here.
 */
/** @type {import('jest').Config} */
module.exports = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: 'src',
  testRegex: '.*\.spec\.ts$',
  transform: {
    '^.+\.ts$': ['ts-jest', { tsconfig: '<rootDir>/../tsconfig.json' }],
  },
  moduleNameMapper: { '^@/(.*)$': '<rootDir>/$1' },
  testEnvironment: 'node',
};
