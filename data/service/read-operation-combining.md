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
  - `hints.readExpressionsByPrimaryKey`: which `readExpressions` were requested for which object
    (see below)
  - `hints.referrerOperations` and `referrers`: the collected referrer operations
  - its own `DataStream`
- The combined read operation is passed to `_handleReadOperationWithDelegate()` directly. It is not
  dispatched again, because the original read operations already went through event propagation.
- Responses refer to the combined read operation. `contextForPendingDataOperation()` finds the
  combined stream through `referrer.dataStream`, so the results are mapped into it.

#### `hints.readExpressionsByPrimaryKey`

`data.readExpressions` on the combined read operation is the union of every original read
operation's `readExpressions`. The hint keeps track of which object asked for which ones.

- It maps each object's primary key to the `readExpressions` requested for it, in the order they
  were requested, without duplicates. For example:
  `{"12345": ["foo", "bar"], "23456": ["baz", "bat"]}`.
- Only read operations whose criteria is named `rawDataPrimaryKeyCriteria` and that have
  `readExpressions` are recorded. Read operations for the same primary key are merged.
- The key comes from `_primaryKeyForReadOperationCriteria()`. It runs the criteria parameters
  through `primaryKeyForTypeRawData()`, so it matches `DataIdentifier.primaryKey`: compound keys are
  joined with `/`. If that fails it falls back to `parameters.id`. A criteria with a single
  non-object parameter uses that value.
- The hint is only set when at least one primary key was recorded. Like other hints, it's
  serialized with the operation, so `WebSocketDataOperationService` sends it to the server.

### 4. Distribution: `_distributeCombinedReadOperationResults(parts, values)`

When the combined stream is done, each original read operation's values are picked in one of two
ways.

**Property reads** (`rawDataPrimaryKeyCriteria` with `readExpressions`, as created by
`fetchObjectProperty`) are matched by data identifier, not by evaluating a criteria
(`_combinedReadValuesForPrimaryKeyReadOperation()`):

- **Non-relationship readExpressions** return the object itself, found among the results by type
  (or subtype) and primary key.
- **Relationships** return the results whose primary key is among the object's raw foreign key
  values. Those values are read from the rule's `requirements` in `hints.snapshot` or the object's
  snapshot. Single values, arrays, and compound keys (as JSON) are supported.
- **When this can't be done reliably**, the read operation is handled on its own after the others
  are distributed. This happens if the foreign key is on the related objects' side (requirements
  equal the object's primary keys), if the snapshot or a requirement is missing, if no mapping is
  found, or if a non-relationship read doesn't find its object.

**Other read operations** are matched by evaluating their criteria:

1. `_combinedReadValueSatisfiesCriteria(value, snapshot, criteria)` evaluates the read operation's
   criteria on each result, and matching objects are added to its `dataStream`:
   - criteria reading `dataIdentifier` on the object (`dataIdentifier == $`,
     `dataIdentifier.primaryKey == $`) are evaluated on the data object, as `dataIdentifier` isn't
     raw data and snapshots don't have it. `$dataIdentifier` (a parameter) and
     `category.dataIdentifier` (another object's) don't count.
   - other criteria are evaluated on the result's snapshot, taken from the service that owns it.

   Subclasses can override that method (see `SerializedDataService` below).
2. If `criteria.parameters.indexByEntry` exists, results are put in parameter order
   (`_insertIntoResultBasedOnPositionInCriteria`).

In both cases the values aren't added to the original `dataStream` directly. They're delivered
by a `ReadCompletedOperation` for that read operation (see below). If an error occurs while
picking a read operation's values, it gets a `ReadFailedOperation` instead, and the other read
operations aren't affected.

#### Delivering results: `_dispatchCombinedReadOperationResponse()`

Each original read operation gets a completion operation of its own, dispatched on its target:

- `referrer` is the original read operation, and `rawDataService` is the combining service.
- `data` holds that read operation's values. They are already mapped data objects (`DataObject`
  instances), so `handleReadUpdateOperation()` sees `data[0] instanceof DataObject` and adds them
  to the stream as is instead of mapping them again. An empty result is `[]`.
- If nothing stops it, the combining service's own `handleReadCompletedOperation()` finds the
  stream through `referrer.dataStream`, adds the values and calls `dataDone()`.
- The read operation's completion promise, if any, is resolved with that operation once its
  propagation is over, including the promises listeners return.

**Why dispatch instead of completing the stream directly.** The combined read operation is
private to the combining service, but the original read operations aren't. Each one was
dispatched to every service handling its target, one after the other, and the combining service
is only one of them. What it found is its share of the answer.

Completing the streams directly used to resolve them before the next services even received
the read operations. Their results then arrived on an already resolved stream and were lost. For
example:

1. `getObjectProperties(question, "possibleAnswers")`.
2. `WebSocketDataOperationService` combines the read operation with others and finds nothing.
3. The original stream resolves with `[]`.
4. `SerializedDataService` gets the read operation, finds the answers, and nobody receives them.

With a dispatched completion, coordinators handle it exactly as they would for an uncombined read
operation. `SynchronizationDataService` sees the destination's empty answer while other child
services haven't answered yet, so it stops the propagation. The stream stays open, the
EventManager hands the read operation to `SerializedDataService`, and its results resolve the
stream.

Because the completion promise is only resolved after propagation, the coordinators have already
decided, by the time the read operation resumes, whether it should reach the next services at all.
For instance, `SynchronizationDataService` calls `readOperation.stopImmediatePropagation()` when
data was found.

Previously, property reads rebuilt their criteria with
`converter.convertCriteriaForValue(primaryKey)`. That passed the object's primary key where the
converter expects its raw foreign key values. For to-many relationships with `$.has(id)` this
threw `TypeError: Can't call "has" of <primaryKey>`.

### 5. Failure and edge cases

- **The combined read fails** (stream rejected, a `ReadFailedOperation`, or an exception):
  `_failCombinedReadOperations()` dispatches a `ReadFailedOperation` for every original read
  operation. That failure is only the combining service's: while other services handling the read
  operations haven't answered, `SynchronizationDataService` stops it so they can still succeed.
  Otherwise the combining service's `handleReadFailedOperation()` rejects the stream. It finds the
  stream through `referrer.dataStream`, because original read operations aren't registered as
  pending.
- **The delegate prevents the combined read operation:** this can happen, for example, when
  `SynchronizationDataService` finds the data in its destination data service. The original read
  operations are then handled one by one (`_handleReadOperationsIndividually()`), so the delegate
  gets a say on each one.
- **Settle once:** an `isSettled` flag on each group makes sure it is settled only once.

## `promisesReadCompletionOperation` support

When `promisesReadCompletionOperation` is `true`, each queued read operation's promise resolves
with the completion operation dispatched for it (see "Delivering results" above), once that
operation has propagated:

- **Success:** a `ReadCompletedOperation` whose `referrer` is the original read operation, whose
  `target` is that read operation's target, and whose `data` holds the objects belonging to it.
- **Failure:** a `ReadFailedOperation` for that read operation.

> **Note:** `data` holds mapped data objects (`DataObject` instances), not raw data.
> Completion operations that a RawDataService dispatches from its own raw results carry raw data.

## SynchronizationDataService

A `ReadCompletedOperation` whose `data` are `DataObject` instances, such as one distributing the
results of a combined read operation, has nothing left to synchronize. The sync service already
handled the combined read's own completion, and `_saveOriginReadCompletedOperationDataToDestinationDataService()`
expects raw data anyway. In
`_captureSynchronizationDataServiceReadCompletionOperation()`, such an operation:

- is registered like any completion
- stops the original read operation (`stopImmediatePropagation()`), as for uncombined reads, when
  it comes from the destination data service or the destination handles its target
- isn't stopped itself, so the combining service feeds the stream.

Empty completions from combined reads aren't flagged differently from other empty completions.
They go through the usual "no data found" handling, which is what lets origin data services answer.

## WebSocketDataOperationService

`data/service/web-socket-data-operation-service.js`:

- **`handleReadOperation`:** still skips `OAuthAccessToken` reads. Otherwise it calls
  `RawDataService.prototype.handleReadOperation`. The copy of the delegate code it had was removed.
- **`_canCombineReadOperation`:** also requires `application.identity`. Reads can't be sent before
  there is an identity, so there's no reason to hold them.
- Its own per-microtask socket batching still runs, after the debounce.
- Parent methods are called with `RawDataService.prototype.<method>.call(this, ...)`, because
  `super` isn't available inside `addClassProperties` `value: function` definitions.

`HttpService` still overrides `handleReadOperation` without calling `super`, so it **does not
combine** read operations.

## SerializedDataService

`SerializedDataService.handleReadOperation` calls `RawDataService.prototype.handleReadOperation`,
so its read operations are combined.

- **Primary key criteria:** serialized instances carry their primary key as
  `dataIdentifier.primaryKey`, or `identifier` when they have no `dataIdentifier`. They have no
  `id` property. `_mapCriteria()` walks the criteria's syntax and replaces every `id` / `identifier`
  read on the object with `dataIdentifier.primaryKey ?? identifier`, keeping the parameters as is.
  It doesn't match the expression against fixed strings, so it works however criteria were combined
  and their parameters aliased (`id == $p1 || id == $p2`).
- **Distribution:** snapshots don't carry the primary key either. `_combinedReadValueSatisfiesCriteria()`
  maps the criteria the same way, and since mapped criteria read `dataIdentifier`, `RawDataService`
  evaluates them on the data object.

## Interaction with the EventManager queue

`EventManager.handleEvent` (`core/event/event-manager.js`) can hold an event until an unrelated
event of the same type finishes propagating. This only happens in the browser, and only for events
that opt in.

### `dispatchesAfterPendingPropagation`

`MutableEvent.dispatchesAfterPendingPropagation` defaults to `false`. A wrapper event reads the
value from the event it wraps unless it's set explicitly.

- **`false` (default):** `handleEvent` handles the event right away. It's never queued, never
  marked active, and finishing it never starts a queued event.
- **`true`:** while an unrelated event of the same type that also opted in is propagating, the
  event waits in the queue. Events whose `referrer` or `referrers` chain contains an active event
  are dispatched right away, because they're needed to finish that propagation. The next queued
  event is handled in `_finalizeHandleEvent`, after `propagationPromise` if a listener returned a
  promise.
- **Outside the browser** (Node or workers, no `window`), there is no queue.

No event sets the property to `true` today, so in practice nothing is queued.

### Effect on read combining

- **Read operations reach `handleReadOperation` together.** Read operations dispatched close
  together all reach the combining queue during the debounce window and get combined, whether
  `promisesReadCompletionOperation` is on or off.
- **No deadlock.** Nested read operations needed to handle a combined read operation (access
  token, identity) are never queued behind the original read operations.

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
- **One server failure fails them all, in that service.** If the combined read operation fails,
  every original read operation gets a `ReadFailedOperation` from that service. Other services
  handling the read operations can still answer them if a coordinator stops the failure.
- **Specs must put the service in the type's event path.** Results are dispatched on the read
  operation's target. Without an application `mainService`, set `objectDescriptor.composedPath`
  (see `test/spec/data/raw-data-service-combined-read-spec.js`).
- **No event is queued anymore.** Before, in the browser, every event type was handled one event
  at a time per type. Now nothing is, unless an event sets `dispatchesAfterPendingPropagation` to
  `true`. That covers all data operations, change events and UI events. Any listener that relies on
  one event at a time needs to opt in.
- **Mostly untested.** The changes are syntax-checked (`node --check`). The EventManager queue code
  and the `MutableEvent.dispatchesAfterPendingPropagation` defaults were checked in a standalone
  Node script that runs them in isolation. `npm test` is currently broken.
  `test/spec/data/raw-data-service-combined-read-spec.js` covers combining. That includes a
  combining service that finds nothing, followed by another service that has the data.
