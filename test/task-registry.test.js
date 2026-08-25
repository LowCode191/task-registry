import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { TaskRegistry } from '../src/task-registry.js'

function fixture() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'task-registry-'))
  let tick = 0
  const registry = new TaskRegistry({
    logPath: path.join(directory, 'task-registry.jsonl'),
    indexPath: path.join(directory, 'task-registry-index.json'),
    clock: () => new Date(Date.UTC(2026, 0, 1, 0, 0, tick++)),
    idFactory: () => 'task-1',
  })
  return { directory, registry }
}

test('append and index round-trip', () => {
  const { registry } = fixture()
  const created = registry.create({ ownerId: 'worker-1', title: 'Build artifact' })
  assert.equal(registry.get(created.id).title, 'Build artifact')
  assert.equal(registry.rebuildIndex(), 1)
  assert.deepEqual(registry.get(created.id), created)
})

test('same update is idempotent', () => {
  const { directory, registry } = fixture()
  registry.create({ ownerId: 'worker-1', title: 'Build artifact' })
  registry.update('task-1', { summary: 'ready' })
  const before = fs.readFileSync(path.join(directory, 'task-registry.jsonl'), 'utf8')
  registry.update('task-1', { summary: 'ready' })
  assert.equal(fs.readFileSync(path.join(directory, 'task-registry.jsonl'), 'utf8'), before)
})

test('validates state transitions and tracks retries', () => {
  const { registry } = fixture()
  registry.create({ ownerId: 'worker-1', title: 'Build artifact' })
  registry.update('task-1', { status: 'in-progress' })
  registry.update('task-1', { status: 'blocked' })
  registry.update('task-1', { status: 'done' })
  assert.ok(registry.get('task-1').completedAt)
  assert.throws(() => registry.update('task-1', { status: 'blocked' }), /invalid transition/)
  assert.equal(registry.update('task-1', { status: 'running' }).retriesCount, 1)
})

test('rebuild tolerates malformed log lines', () => {
  const { directory, registry } = fixture()
  registry.create({ ownerId: 'worker-1', title: 'Build artifact' })
  fs.appendFileSync(path.join(directory, 'task-registry.jsonl'), '{not-json}\n')
  assert.equal(registry.rebuildIndex(), 1)
  assert.equal(registry.get('task-1').status, 'running')
})

test('compaction retains only the latest snapshot', () => {
  const { directory, registry } = fixture()
  registry.create({ ownerId: 'worker-1', title: 'Build artifact' })
  registry.update('task-1', { summary: 'ready' })
  assert.equal(registry.compact(), 1)
  const rows = fs.readFileSync(path.join(directory, 'task-registry.jsonl'), 'utf8').trim().split('\n')
  assert.equal(rows.length, 1)
  assert.equal(JSON.parse(rows[0]).task.summary, 'ready')
})

test('stores definition-of-done and evidence pointers', () => {
  const { registry } = fixture()
  const task = registry.create({
    ownerId: 'worker-1',
    title: 'Build artifact',
    definitionOfDone: [{ check: 'tests pass', passed: true, evidence: 'npm test' }],
    evidencePointers: [{ kind: 'command', value: 'npm test' }],
  })
  assert.equal(task.definitionOfDone[0].passed, true)
  assert.equal(task.evidencePointers[0].kind, 'command')
})
