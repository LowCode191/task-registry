import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { TaskRegistry } from '../src/task-registry.js'

test('acceptance: registry survives index loss and malformed rows', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'task-registry-acceptance-'))
  const options = {
    logPath: path.join(directory, 'registry.jsonl'),
    indexPath: path.join(directory, 'index.json'),
    clock: () => '2026-01-01T00:00:00.000Z',
    idFactory: () => 'acceptance-1',
  }
  const first = new TaskRegistry(options)
  first.create({ ownerId: 'worker-7', title: 'Acceptance task' })
  first.update('acceptance-1', { status: 'done', summary: 'complete' })
  fs.appendFileSync(options.logPath, 'malformed\n')
  fs.unlinkSync(options.indexPath)

  const reopened = new TaskRegistry(options)
  assert.equal(reopened.get('acceptance-1').status, 'done')
  assert.equal(reopened.list({ ownerId: 'worker-7' }).length, 1)
})
