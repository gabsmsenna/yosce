import { createRequire } from 'node:module'
import { relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const root = fileURLToPath(new URL('..', import.meta.url))

export function includesSource(file) {
  return /^src\/(?!test\/).*\.tsx?$/.test(file) && !/\.(test|d)\.tsx?$/.test(file)
}

export function instrumentSource(code, file) {
  const { createInstrumenter } = require('istanbul-lib-instrument')
  const instrumenter = createInstrumenter({
    esModules: true,
    compact: false,
    produceSourceMap: true,
    parserPlugins: ['typescript', 'jsx'],
  })
  return {
    code: instrumenter.instrumentSync(code, file),
    map: instrumenter.lastSourceMap(),
    coverage: instrumenter.lastFileCoverage(),
  }
}

export function coveragePlugin() {
  return {
    name: 'easy-osce-coverage',
    enforce: 'pre',
    transform(code, id) {
      const file = relative(root, id.split('?')[0])
      if (includesSource(file)) {
        const instrumented = instrumentSource(code, file)
        return { code: instrumented.code, map: instrumented.map }
      }
    },
  }
}
