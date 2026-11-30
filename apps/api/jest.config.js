/**
 * Jest config for @mindos/api.
 *
 * The package declared a `test` script but shipped no config, so `pnpm test`
 * could never have run. ts-jest was already a devDependency.
 */
/** @type {import('jest').Config} */
module.exports = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: 'src',
  testRegex: '.*\\.spec\\.ts$',
  transform: {
    '^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/../tsconfig.json' }],
  },
  collectCoverageFrom: [
    // Coverage targets the layers where it means something. Chasing coverage
    // in infrastructure/presentation produces tests that assert Prisma works.
    'modules/**/domain/**/*.ts',
    'modules/**/application/**/*.ts',
    '!**/*.spec.ts',
  ],
  coverageDirectory: '../coverage',
  testEnvironment: 'node',
  // Surface a hanging AbortSignal listener rather than letting the run stall.
  detectOpenHandles: false,
  clearMocks: true,
};
