import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import coverageLib from 'istanbul-lib-coverage'
import reportLib from 'istanbul-lib-report'
import reports from 'istanbul-reports'
import { includesSource, instrumentSource } from './instrument.mjs'

const frontend = fileURLToPath(new URL('..', import.meta.url))
const output = fileURLToPath(new URL('../../.local/coverage/frontend/', import.meta.url))
const snapshots = process.env.OSCE_COVERAGE_DATA
const combined = coverageLib.createCoverageMap()
const unit = coverageLib.createCoverageMap()
for (const path of readdirSync(join(frontend, 'src'), { recursive: true })) {
  const file = 'src/' + path
  if (includesSource(file)) {
    const { coverage } = instrumentSource(readFileSync(join(frontend, file), 'utf8'), file)
    combined.addFileCoverage(coverage)
    unit.addFileCoverage(structuredClone(coverage))
  }
}

const files = readdirSync(snapshots)
for (const source of ['vitest', 'chromium']) {
  const captures = files.filter(file => file.startsWith(source + '-'))
  if (!captures.length) throw new Error('Dados de cobertura ausentes para ' + source)
  for (const file of captures) {
    const coverage = JSON.parse(readFileSync(join(snapshots, file), 'utf8'))
    combined.merge(coverage)
    if (source === 'vitest') unit.merge(coverage)
  }
}
console.log('Cobertura Vitest:', JSON.stringify(unit.getCoverageSummary().toJSON()))
const context = reportLib.createContext({
  dir: output,
  coverageMap: combined,
  sourceFinder: file => readFileSync(join(frontend, file), 'utf8'),
})
for (const format of ['text-summary', 'html', 'json-summary']) reports.create(format).execute(context)
