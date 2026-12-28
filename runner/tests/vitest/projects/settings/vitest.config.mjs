export default {
  define: { BUILT_FOR: '"tests"' },
  resolve: { alias: { '~': new URL('./src', import.meta.url).pathname } },
  test: {
    environment: 'node', include: ['test/**/*.check.js'], exclude: ['test/left-out.check.js'], includeSource: ['src/**/*.js'],
    globals: true, setupFiles: ['./setup.js'], env: { FROM_SETTINGS: 'yes' }, provide: { colour: 'green' },
    testTimeout: 100, hookTimeout: 5000, clearMocks: true, mockReset: true, restoreMocks: true, unstubEnvs: true, unstubGlobals: true,
    retry: 1, sequence: { hooks: 'list' }, maxConcurrency: 2, maxWorkers: 1, expect: { requireAssertions: true }, chaiConfig: { truncateThreshold: 80 },
    fakeTimers: { toFake: ['Date'] }, snapshotFormat: { printBasicPrototype: true }, taskTitleValueFormatTruncate: 12,
    resolveSnapshotPath: (file, extension) => file.replace('/test/', '/stored/') + extension,
    onUnhandledError: (error) => !error.message.includes('to be ignored'),
  },
}
