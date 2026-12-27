import { rmSync } from 'node:fs'
import { databasePath } from './client.ts'

const path = databasePath()
rmSync(path, { force: true })
rmSync(`${path}-shm`, { force: true })
rmSync(`${path}-wal`, { force: true })

console.log(`removed ${path}`)
