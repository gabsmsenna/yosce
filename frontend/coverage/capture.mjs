import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

export function writeSnapshot(source, counters) {
  if (!counters) throw new Error('A instrumentação de cobertura do frontend não foi carregada.')
  writeFileSync(join(process.env.OSCE_COVERAGE_DATA, source + '-' + randomUUID() + '.json'), JSON.stringify(counters))
}
