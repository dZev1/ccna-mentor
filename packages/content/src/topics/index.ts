import type { Topic } from '@ccna/shared'
import { domain1Topics } from './domain1.ts'
import { domain2Topics } from './domain2.ts'
import { domain3Topics } from './domain3.ts'
import { domain4Topics } from './domain4.ts'
import { domain5Topics } from './domain5.ts'
import { domain6Topics } from './domain6.ts'

export const topics: Topic[] = [
  ...domain1Topics,
  ...domain2Topics,
  ...domain3Topics,
  ...domain4Topics,
  ...domain5Topics,
  ...domain6Topics,
]
