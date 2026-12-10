# Task Registry

Independent agents need shared, durable work state: tasks must be created, claimed, updated, and closed idempotently, and the record must survive crashes, partial writes, and malformed lines. Task Registry is the task-registry substrate for multi-agent fleets.

## Quickstart

Task Registry has no runtime dependencies. Clone the repository and run the example with Node.js 20 or newer—there is nothing to install:

```sh
git clone https://github.com/LowCode191/task-registry.git
cd task-registry
node examples/task-lifecycle.mjs
```

## Runnable example

[`examples/task-lifecycle.mjs`](examples/task-lifecycle.mjs) creates a task, claims it, submits the same update twice without double-applying it, completes it, and rebuilds the registry after a malformed log line.

Expected output:

```text
1. create: release-demo -> running
2. claim: worker-7 -> in-progress
3. idempotent update: double-submit -> 0 duplicate rows
4. complete: release-demo -> done
5. recover: malformed line ignored; release-demo remains done
```

## Field notes

As of August 2026, this design is distilled from a registry that has tracked 345 tasks in a production multi-agent system: 300 completed tasks across 18 distinct task types from April through August 2026.

## Design notes

### State model

Tasks begin in `running`, can be claimed as `in-progress`, and may move through `blocked` before reaching terminal `done` or `failed` states. Terminal tasks can return to `running` for a tracked retry. Each record can carry a definition of done, evidence pointers, summaries, commits, and caller-defined metadata.

### Idempotent updates

Creating an existing task with the same values returns the existing record. Repeating an identical update returns the current record without appending another log row, so retries do not double-apply a change.

### Malformed-line tolerance

The append-only JSONL log is the durable record. Index rebuilding skips malformed rows and continues through later valid rows, allowing recovery from a partial or damaged write without discarding healthy task history. The JSON index is materialized state and can be rebuilt from the log.

### Compaction

`compact()` rewrites the log to one current snapshot per task using a temporary file and atomic rename, then rebuilds the materialized index. This bounds replay work while preserving current registry state.

### Injected adapters

Filesystem storage locations, the clock, and the identifier factory are injected at construction, so callers can isolate registries and make behavior deterministic without adding dependencies. The built-in implementation uses Node.js filesystem primitives. The library surface is the API; there is no server layer.

## Family

Task Registry is part of a family of agent-fleet coordination primitives, alongside [Relay Ledger](https://github.com/LowCode191/relay-ledger) and [Murphy's Law](https://github.com/LowCode191/murphys-law).

## License

Licensed under Apache-2.0. Contributions are welcome under the same license, and every commit must carry a Developer Certificate of Origin (DCO) `Signed-off-by` trailer. See [`LICENSE`](LICENSE) and [`NOTICE`](NOTICE).
