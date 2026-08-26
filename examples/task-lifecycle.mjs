import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { TaskRegistry } from '../src/task-registry.js'

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'task-registry-example-'))
const options = {
  logPath: path.join(directory, 'registry.jsonl'),
  indexPath: path.join(directory, 'index.json'),
  clock: () => '2026-08-26T12:00:00.000Z',
  idFactory: () => 'release-demo',
}

try {
  const registry = new TaskRegistry(options)
  const created = registry.create({ ownerId: 'shared-queue', title: 'Package a release' })
  console.log(`1. create: ${created.id} -> ${created.status}`)

  const claimed = registry.update(created.id, {
    status: 'in-progress',
    metadata: { claimedBy: 'worker-7' },
  })
  console.log(`2. claim: ${claimed.metadata.claimedBy} -> ${claimed.status}`)

  registry.update(created.id, { summary: 'release files prepared' })
  const rowsAfterFirstUpdate = fs.readFileSync(options.logPath, 'utf8').trim().split('\n').length
  registry.update(created.id, { summary: 'release files prepared' })
  const rowsAfterSecondUpdate = fs.readFileSync(options.logPath, 'utf8').trim().split('\n').length
  console.log(`3. idempotent update: double-submit -> ${rowsAfterSecondUpdate - rowsAfterFirstUpdate} duplicate rows`)

  const completed = registry.update(created.id, { status: 'done' })
  console.log(`4. complete: ${completed.id} -> ${completed.status}`)

  fs.appendFileSync(options.logPath, 'malformed line\n')
  fs.unlinkSync(options.indexPath)
  const reopened = new TaskRegistry(options)
  console.log(`5. recover: malformed line ignored; ${reopened.get(created.id).id} remains ${reopened.get(created.id).status}`)
} finally {
  fs.rmSync(directory, { recursive: true })
}
