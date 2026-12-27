import { defineConfig } from 'vitest/config'
export default defineConfig({
  test: {
    pool: 'forks', fileParallelism: true, maxWorkers: 3, testTimeout: 20_000, hookTimeout: 130_000,
    execArgv: ['--disable-warning=ExperimentalWarning'], server: { deps: { external: [/node:sqlite/] } },
    include: ['tests/**/*.test.ts']
  }
})
