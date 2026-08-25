# Task Registry

A small, dependency-free task registry backed by an append-only JSONL log.

## API

```js
import { TaskRegistry } from 'task-registry'

const tasks = new TaskRegistry({
  logPath: './data/task-registry.jsonl',
  indexPath: './data/task-registry-index.json',
  clock: () => new Date(),
})

const task = tasks.create({ ownerId: 'worker-1', title: 'Ship change' })
tasks.update(task.id, { status: 'done', evidencePointers: ['npm test'] })
```

`create`, `update`, `get`, and `list` form the main boundary. `rebuildIndex`
recovers the materialized index from the append log, while `compact` rewrites
the log to one current snapshot per task. Storage paths, clock, and identifier
factory are injected.

Supported states are `running`, `in-progress`, `blocked`, `done`, and `failed`.
Repeated identical updates do not append duplicate log rows.

This repository is local-only while extraction and review are in progress.
