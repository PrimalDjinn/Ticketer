import { globSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig, type TestProjectInlineConfiguration } from 'vitest/config'

const rootDir = fileURLToPath(new URL('.', import.meta.url))

/** Plain Node tests: shared and server utilities, no Nuxt. `*.test.ts` in tests/, shared/ and server/. */
const unit: TestProjectInlineConfiguration = {
  test: {
    name: 'unit',
    include: ['tests/**/*.test.ts', 'shared/**/*.test.ts', 'server/**/*.test.ts'],
    exclude: ['**/*.nuxt.test.ts', '**/node_modules/**'],
    environment: 'node',
  },
}

/**
 * Tests that need the Nuxt runtime (components, composables, auto-imports): name them `*.nuxt.test.ts`.
 * The project only loads when such a file exists, because @nuxt/test-utils boots Nuxt to configure it.
 */
const nuxtTests = globSync('{app,shared,server,tests}/**/*.nuxt.test.ts', { cwd: rootDir })
async function nuxt(): Promise<TestProjectInlineConfiguration> {
  const { defineVitestProject } = await import('@nuxt/test-utils/config')
  return defineVitestProject({
    test: {
      name: 'nuxt',
      include: ['**/*.nuxt.test.ts'],
      environment: 'nuxt',
      environmentOptions: { nuxt: { rootDir, domEnvironment: 'happy-dom' } },
      // Booting Nuxt takes a while on a busy machine.
      hookTimeout: 120_000,
    },
  })
}

export default defineConfig({
  test: {
    projects: nuxtTests.length ? [unit, await nuxt()] : [unit],
  },
})
