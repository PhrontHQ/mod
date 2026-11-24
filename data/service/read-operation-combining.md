# Read Operation Combining

Read operations for the same type that arrive close together are combined into a single read
operation. This used to happen on `DataQuery` objects in `DataService.fetchData`. It now happens
on `ReadOperation` objects in `RawDataService.handleReadOperation`.

## Overview

| | Before | After |
| --- | --- | --- |
| Where | `DataService.fetchData` | `RawDataService.handleReadOperation` |
| What is combined | `DataQuery` objects | `ReadOperation` objects |
| When | Once per microtask | After a 50 ms debounce (restarted by each new read) |
| Combined criteria name | `"DataServiceCombinedCriteria"` | `"RawDataServiceCombinedCriteria"` |

`DataService.fetchData` now always calls `_fetchData()` directly. These members were removed from
`DataService`:

- `_pendingCriteriaByTypeToCombine`
- `_combinesFetchData`
- `_fetchCombinedDataMicrotask`
- `_fetchCombinedDataMicrotaskFunctionForTypeQueryParts`
- `_insertIntoResultBasedOnPositionInCriteria`

## How it works

All code is in `data/service/raw-data-service.js`.

### 1. Eligibility: `_canCombineReadOperation(readOperation)`

A read operation can be combined only if all of these are true:

- `combinesReadOperations` is `true` (the default).
- It has a local `dataStream`. Results are distributed to the original streams.
- It has a `criteria`, and that criteria isn't named
  `RawForeignValueToObjectConverterCombinedCriteria`.
- It isn't a combined read operation that this service created.
- The service handles the target type (`handlesType`).
- `data` has no `sizeLimit`, `batchSize` or `orderings`, and doesn't set
  `includesChildObjectDescriptors === false`.

Read operations that can't be combined go straight to `_handleReadOperationWithDelegate()`. That
method runs the existing `rawDataServiceWillHandleReadOperation` delegate step and then calls
`_handleReadOperation()`.

### 2. Queueing: `_queueReadOperationToCombine(readOperation)`

- Read operations are grouped by **target type**, then by **identity**.
- Each group collects:
  - the read operations
  - their criteria, without duplicates (deduplicated by `criteria.toString()`)
  - the union of their `readExpressions`
  - referrer operations taken from `hints.referrerOperation` and `hints.referrerOperations`
- **Debounce:** every new read operation clears the timer and restarts it for
  `combineReadOperationsDebounceDelay` ms (default `50`).
- If `promisesReadCompletionOperation` is `true`, each queued read operation gets its own promise,
  which `handleReadOperation` returns.

### 3. Combining: `_handleCombinedReadOperationForTypeReadOperationParts(type, parts)`

When the timer fires, `_combinePendingReadOperations()` resets the queue first. It then handles
each group:

- **One read operation in the group:** it's handled as is.
- **Several read operations:** a single `ReadOperation` is built with:
  - `criteria`: `Criteria.or(...)` of the group's criteria, named `"RawDataServiceCombinedCriteria"`
  - `identity` and `locales` from the first read operation
  - `data.readExpressions`: the merged set
  - `hints.referrerOperations` and `referrers`: the collected referrer operations
  - its own `DataStream`
- The combined read operation is passed to `_handleReadOperationWithDelegate()` directly. It is not
  dispatched again, because the original read operations already went through event propagation.
- Responses refer to the combined read operation. `contextForPendingDataOperation()` finds the
  combined stream through `referrer.dataStream`, so the results are mapped into it.

### 4. Distribution: `_distributeCombinedReadOperationResults(parts, values)`

When the combined stream is done, for each original read operation:

1. If the read operation has `readExpressions`, its criteria may be converted with the mapping
   rule's `converter.convertCriteriaForValue()`. The mapping comes from the service that owns the
   first result, falling back to `this`.
2. Each result's snapshot, taken from the service that owns it, is evaluated against the criteria.
   Matching objects are added to the read operation's `dataStream`.
3. If `criteria.parameters.indexByEntry` exists, results are put in parameter order
   (`_insertIntoResultBasedOnPositionInCriteria`).
4. `dataDone()` is called. If an error occurs, `dataError()` is called on that stream only.

### 5. Failure and edge cases

- **The combined read fails** (stream rejected, a `ReadFailedOperation`, or an exception):
  `_failCombinedReadOperations()` rejects every original stream.
- **The delegate prevents the combined read operation:** this can happen, for example, when
  `SynchronizationDataService` finds the data in its destination data service. The original read
  operations are then handled one by one (`_handleReadOperationsIndividually()`), so the delegate
  gets a say on each one.
- **Settle once:** an `isSettled` flag on each group makes sure it is settled only once.

## `promisesReadCompletionOperation` support

When `promisesReadCompletionOperation` is `true`, each queued read operation still gets a
completion operation for itself:

- **Success:** a `ReadCompletedOperation` whose `referrer` is the original read operation, whose
  `target` is that read operation's target, and whose `data` is a copy of the objects distributed
  to its stream.
- **Failure:** a `ReadFailedOperation` for that read operation.

> **Note:** `data` holds mapped data objects, not raw data. Completion operations that a
> RawDataService dispatches itself carry raw data.

## WebSocketDataOperationService

`data/service/web-socket-data-operation-service.js`:

- **`handleReadOperation`:** still skips `OAuthAccessToken` reads. Otherwise it calls
  `RawDataService.prototype.handleReadOperation`. The copy of the delegate code it had was removed.
- **`_canCombineReadOperation`:** also requires `application.identity`. Reads can't be sent before
  there is an identity, so there's no reason to hold them.
- Its own per-microtask socket batching still runs, after the debounce.
- Parent methods are called with `RawDataService.prototype.<method>.call(this, ...)`, because
  `super` isn't available inside `addClassProperties` `value: function` definitions.

`HttpService` and `SerializedDataService` still override `handleReadOperation` without calling
`super`, so they **do not combine** read operations.

## Interaction with the EventManager queue

`EventManager.handleEvent` (`core/event/event-manager.js`) serializes events by type, in the
browser only:

- All read operations share the type `readOperation`, whatever their target.
- While one read operation is propagating, new ones are queued unless their `referrer` or
  `referrers` chain contains an event that is still active (`_hasActiveReferrer`).
- The next queued event is handled in `_finalizeHandleEvent`. That runs right away if every
  listener returned synchronously. If any listener returned a promise, it waits for
  `propagationPromise`.
- In Node or workers (no `window`), there is no queue.

### Case 1: `promisesReadCompletionOperation` is `false` (default)

Combining works.

- Queued read operations make `handleReadOperation` return `undefined`. If no other listener
  returns a promise, propagation finishes synchronously and all read operations in a burst reach
  the combining queue.
- If another listener returns a promise (for example async access policies in
  `DataService.captureReadOperation`), read operations are serialized but finish quickly. The
  50 ms debounce still collects them into the same group. A per-microtask flush would miss them.

### Case 2: `promisesReadCompletionOperation` is `true`

Combining does not happen, and the read can deadlock.

1. **No combining.** The first read operation's listener returns a promise that settles only after
   the debounce and the full round trip. Every other `readOperation` waits in the EventManager
   queue meanwhile. Each read is then handled on its own, and each pays an extra 50 ms.
2. **Possible deadlock.** Suppose handling the combined read operation needs a nested read, such as
   an access token or identity requested with `hints.referrerOperation`. That nested read's
   referrer is the combined read operation, which was never dispatched and so is never marked
   active by the EventManager. The nested read is queued behind the original read, which is waiting
   on the combined read, which is waiting on the nested read.

No existing service hits this today: `HttpService` doesn't combine, and
`WebSocketDataOperationService` skips `OAuthAccessToken`. Any other RawDataService that turns on
`promisesReadCompletionOperation` in the browser would.

### Options for Case 2

| Option | Combining | Deadlock | Trade-off |
| --- | --- | --- | --- |
| **1. Don't combine when the flag is on** (recommended) | No (not possible anyway) | Fixed | None in practice |
| 2. Add the original read operations to the combined read operation's `referrers` | No | Fixed | Changes what is serialized to the server |
| 3. Return `undefined` for queued read operations even when the flag is on | Yes | Fixed | Breaks the `promisesReadCompletionOperation` contract and serial "stop early" behavior |

## Configuration

| Property | Default | Description |
| --- | --- | --- |
| `combinesReadOperations` | `true` | Turns read operation combining on or off for a service |
| `combineReadOperationsDebounceDelay` | `50` | Debounce delay, in ms, before pending read operations are combined |

## Things to watch

- **Every read that can be combined is delayed by at least 50 ms**, even if nothing is combined
  with it.
- **No maximum wait.** Read operations arriving less than 50 ms apart keep restarting the timer.
- **Merged `readExpressions` may return more properties** than an individual read operation asked
  for.
- **Server-side services must handle the combined reads.** They need to accept `or` criteria and
  merged `readExpressions` (relevant for `WebSocketDataOperationService`).
- **Per-read `referrer` is lost.** A combined read operation keeps `referrers` from hints, but not
  each original read operation's own `referrer`.
- **One server failure fails them all.** If the combined read operation fails, every original read
  operation fails with it.
- **Untested.** These changes have only been syntax-checked (`node --check`). `npm test` is
  currently broken, and no spec covers combining yet.
