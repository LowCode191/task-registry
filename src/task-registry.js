import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export const TASK_STATUSES = Object.freeze(['running', 'in-progress', 'done', 'failed', 'blocked'])

const TERMINAL_STATUSES = new Set(['done', 'failed'])
const TRANSITIONS = {
  running: new Set(['running', 'in-progress', 'done', 'failed', 'blocked']),
  'in-progress': new Set(['in-progress', 'running', 'done', 'failed', 'blocked']),
  blocked: new Set(['blocked', 'running', 'in-progress', 'done', 'failed']),
  done: new Set(['done', 'running']),
  failed: new Set(['failed', 'running']),
}

function sameValue(left, right) {
  return JSON.stringify(left) === JSON.stringify(right)
}

function requireText(value, name) {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError(`${name} is required`)
  return value.trim()
}

function normalizeChecklist(value = []) {
  if (!Array.isArray(value)) throw new TypeError('definitionOfDone must be an array')
  return value.map((item) => {
    if (typeof item === 'string') return { check: requireText(item, 'definitionOfDone check'), passed: null, evidence: null }
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new TypeError('definitionOfDone entries must be strings or objects')
    return {
      check: requireText(item.check, 'definitionOfDone check'),
      passed: item.passed == null ? null : Boolean(item.passed),
      evidence: item.evidence == null ? null : String(item.evidence),
    }
  })
}

function normalizeEvidence(value = []) {
  if (!Array.isArray(value)) throw new TypeError('evidencePointers must be an array')
  return value.map((item) => {
    if (typeof item === 'string') return { kind: 'reference', value: requireText(item, 'evidence pointer') }
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new TypeError('evidencePointers entries must be strings or objects')
    return { kind: item.kind ? String(item.kind) : 'reference', value: requireText(item.value, 'evidence pointer') }
  })
}

export class TaskRegistry {
  constructor({ logPath, indexPath, clock = () => new Date(), idFactory = randomUUID }) {
    this.logPath = path.resolve(requireText(logPath, 'logPath'))
    this.indexPath = path.resolve(requireText(indexPath, 'indexPath'))
    this.clock = clock
    this.idFactory = idFactory
    this.#ensureDirectories()
    if (!fs.existsSync(this.indexPath)) this.rebuildIndex()
  }

  create(input) {
    if (!input || typeof input !== 'object') throw new TypeError('task input is required')
    const id = input.id ? requireText(input.id, 'id') : this.idFactory()
    const existing = this.get(id)
    if (existing) {
      const comparable = { ...input, id: undefined }
      if (Object.entries(comparable).every(([key, value]) => value === undefined || sameValue(existing[key], value))) return existing
      throw new Error(`task ${id} already exists`)
    }

    const now = this.#now()
    const task = {
      id,
      ownerId: requireText(input.ownerId, 'ownerId'),
      title: requireText(input.title, 'title'),
      status: 'running',
      startedAt: now,
      completedAt: null,
      summary: input.summary ?? null,
      commits: Array.isArray(input.commits) ? [...input.commits] : [],
      definitionOfDone: normalizeChecklist(input.definitionOfDone),
      evidencePointers: normalizeEvidence(input.evidencePointers),
      retriesCount: 0,
      metadata: input.metadata && typeof input.metadata === 'object' ? structuredClone(input.metadata) : {},
    }
    this.#append('create', task)
    return structuredClone(task)
  }

  update(id, patch) {
    const task = this.get(id)
    if (!task) throw new Error(`task ${id} not found`)
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new TypeError('patch must be an object')

    const next = structuredClone(task)
    if (patch.status !== undefined) {
      if (!TASK_STATUSES.includes(patch.status)) throw new TypeError(`invalid task status: ${patch.status}`)
      if (!TRANSITIONS[task.status]?.has(patch.status)) throw new Error(`invalid transition: ${task.status} -> ${patch.status}`)
      if (patch.status === 'running' && TERMINAL_STATUSES.has(task.status)) next.retriesCount += 1
      next.status = patch.status
    }
    for (const key of ['summary', 'commits', 'metadata']) {
      if (patch[key] !== undefined) next[key] = structuredClone(patch[key])
    }
    if (patch.definitionOfDone !== undefined) next.definitionOfDone = normalizeChecklist(patch.definitionOfDone)
    if (patch.evidencePointers !== undefined) next.evidencePointers = normalizeEvidence(patch.evidencePointers)

    if (TERMINAL_STATUSES.has(next.status)) {
      next.completedAt ??= this.#now()
    } else {
      next.completedAt = null
    }
    if (sameValue(task, next)) return task
    this.#append('update', next)
    return structuredClone(next)
  }

  get(id) {
    const index = this.#readIndex()
    const task = index.tasks[id]
    return task ? structuredClone(task) : null
  }

  list({ ownerId, status } = {}) {
    return Object.values(this.#readIndex().tasks)
      .filter((task) => ownerId === undefined || task.ownerId === ownerId)
      .filter((task) => status === undefined || task.status === status)
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
      .map((task) => structuredClone(task))
  }

  rebuildIndex() {
    const tasks = {}
    if (fs.existsSync(this.logPath)) {
      for (const line of fs.readFileSync(this.logPath, 'utf8').split('\n')) {
        if (!line.trim()) continue
        try {
          const entry = JSON.parse(line)
          if (entry?.task?.id) tasks[entry.task.id] = entry.task
        } catch {
          // Malformed rows do not invalidate later valid rows.
        }
      }
    }
    this.#writeIndex({ builtAt: this.#now(), tasks })
    return Object.keys(tasks).length
  }

  compact() {
    const tasks = this.#readIndex().tasks
    const rows = Object.values(tasks).map((task) => JSON.stringify({ at: this.#now(), event: 'snapshot', task }))
    const temporaryPath = `${this.logPath}.tmp`
    fs.writeFileSync(temporaryPath, rows.length ? `${rows.join('\n')}\n` : '')
    fs.renameSync(temporaryPath, this.logPath)
    this.rebuildIndex()
    return rows.length
  }

  #append(event, task) {
    const entry = { at: this.#now(), event, task }
    fs.appendFileSync(this.logPath, `${JSON.stringify(entry)}\n`)
    const index = this.#readIndex()
    index.tasks[task.id] = task
    index.builtAt = entry.at
    this.#writeIndex(index)
  }

  #ensureDirectories() {
    fs.mkdirSync(path.dirname(this.logPath), { recursive: true })
    fs.mkdirSync(path.dirname(this.indexPath), { recursive: true })
  }

  #now() {
    const value = this.clock()
    const date = value instanceof Date ? value : new Date(value)
    if (!Number.isFinite(date.getTime())) throw new TypeError('clock returned an invalid date')
    return date.toISOString()
  }

  #readIndex() {
    try {
      const index = JSON.parse(fs.readFileSync(this.indexPath, 'utf8'))
      return index && typeof index.tasks === 'object' ? index : { builtAt: null, tasks: {} }
    } catch {
      this.rebuildIndex()
      return JSON.parse(fs.readFileSync(this.indexPath, 'utf8'))
    }
  }

  #writeIndex(index) {
    const temporaryPath = `${this.indexPath}.tmp`
    fs.writeFileSync(temporaryPath, `${JSON.stringify(index, null, 2)}\n`)
    fs.renameSync(temporaryPath, this.indexPath)
  }
}
