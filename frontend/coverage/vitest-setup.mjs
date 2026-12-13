import { afterAll } from 'vitest'
import { writeSnapshot } from './capture.mjs'

afterAll(() => {
  if (globalThis.__coverage__) writeSnapshot('vitest', globalThis.__coverage__)
})
