# 1.2. Read Results with Included Objects

Status: draft v4, revised against mod's source (`PhrontHQ/mod`: `data/service/data-operation.js`, `data/service/raw-data-service.js`)
Changes since v3:
- No `includedBy` and no `prefetchesReadExpressions`. The read's existing `data.readExpressions` says what to fetch, and each response names the read expression it answers.
- One mode: property fetches use the same protocol.
- To-many completeness is implied by receiving the response for that expression.

Depends on: **1** Three-state values and layered lookups
Used by: **2** Type inheritance in PostgreSQL (`traverse{type}`), and any fetching of properties stored in other tables

---

## 1. Purpose

A read should return, **in one round trip**:

- the **matching objects**: what its criteria select. They become the read's result.
- the objects reached through the read's **`data.readExpressions`**: other parts of the object graph, possibly of other classes, stored in other tables. They are mapped into objects and registered in the client's object cache, but are **not** part of the result.

Uses: the type chain of each matching object (`traverse{type}`); relationships stored in other tables (`location`, `participations.party`); parent hierarchies (`traverse{parent}`).

---

## 2. Current state in mod

### 2.1 Serialization

`DataOperation.serializeSelf` writes `id`, `type`, `timeStamp`, `clientId`, `target` (or `targetModuleId`), `referrerId`, `referrer`, `referrers`, `criteria`, `locales`, `data`, `snapshot`, `context`, `hints` (without `rawDataService`), `needsDataMapping` and `dataMapping`. `deserializeSelf` resolves a string `target` with `mainService.objectDescriptorWithModuleId()`.

### 2.2 Read requests

`RawDataService.handleRead` builds the `ReadOperation`:
- `target`: the query's type;
- `criteria`: with object parameters replaced by primary keys;
- `data.readExpressions`: **what to fetch along with the matching rows**;
- `data.sizeLimit`, `data.batchSize`, `data.orderings`, and `data.includesChildObjectDescriptors`.

### 2.3 Read responses

`RawDataService.responseOperationForReadOperation(readOperation, err, data, isNotLast, responseOperationTarget = readOperation.target)` creates a `ReadUpdateOperation` when `isNotLast`, otherwise a `ReadCompletedOperation` (or a `ReadFailedOperation`). `data` is an array of raw records, and `target` may differ from the read's.

**Today, only one read expression is supported, when it is a relationship to another table.** In that case the `ReadCompletedOperation`'s target is the descriptor of the class at the end of the relationship, not the source object's. `fetchRawObjectProperty` relies on this: it uses the returned objects as the property's value. Matching objects and several relationships can't be returned by one read.

### 2.4 Client handling

- `handleReadUpdateOperation` calls `addRawData(stream, records, operation)` whether or not `operation.target` is the stream's type.
- `addOneRawData` maps with `operation.target` when it differs from the stream's type, records the snapshot, maps the raw data (including the query's `readExpressions`), and then **always calls `stream.addData(object)`**.
- `handleReadCompletedOperation` calls `handleReadUpdateOperation`, then `rawDataDone(stream)`, which waits for the stream's mapping promises.
- `recordSnapshot` merges the keys present in a record and leaves absent keys untouched (document 1, §5.3).
- Rows of subclasses are identified by `rawDataTypeIdentificationCriteria`, by default `fullModuleId == $.fullModuleId`.

### 2.5 Gaps

| # | Gap | Consequence |
| --- | --- | --- |
| G1 | `addOneRawData` adds every mapped object to the stream | Objects reached through read expressions would end up in the caller's result |
| G2 | Rows of the **same class** reached through `traverse{type}` have the read's own target | They are indistinguishable from matching rows |
| G3 | Matching rows map their `readExpressions` immediately | If the related objects haven't arrived yet, converters start fetches for them |
| G4 | No notion of to-many completeness | A set of related rows can't be told apart from a partial one |
| G5 | No way to say what the client already holds | Agreed: `hints.knownObjectIds` (§7) |
| G6 | Subclasses identified by `fullModuleId` | Being replaced by `objectDescriptorId` (in progress) |
| G7 | One relationship per read | Several relationships, or the matching objects plus their relationships, take several reads |

---

## 3. Terms

| Term | Meaning |
| --- | --- |
| **Matching rows** | Raw data of objects matching the read's criteria. They become the read's result. |
| **Expression response** | A response operation whose `data.readExpressions` names the **one** read expression (or path step) it answers. Its rows are cached, not results. |
| **Closing operation** | The `ReadCompletedOperation` that ends the sequence. |

---

## 4. Requirements

- **R1. The result contains matching objects only.**
- **R2. One expression response per read expression, or per step of a path** (`participations`, then `participations.party`). Its `target` is the destination descriptor, which reuses the existing mapping per target (`needsDataMapping` and `dataMapping`). A large result may be split across several responses for the same expression.
- **R3. Every row identifies itself** by primary key and `objectDescriptorId`.
- **R4. Partial rows follow document 1, §5.3.** Every row carries `"knownNullProperties"`.
- **R5. Each object appears once per read.** A matching row is never repeated in an expression response, and expression responses don't repeat each other.
- **R6. Responses may arrive in any order** except that the closing operation comes last. The client defers whatever depends on related objects until completion (§6).
- **R7. Answering a to-many expression means it is complete** for every matching object (§8). An expression that wasn't answered stays unknown.
- **R8. Access policies apply to related rows**, using each row's own descriptor.
- **R9. `sizeLimit` and `batchSize` apply to matching rows only.**
- **R10. Recursive expressions terminate.** `traverse{…}` follows ids with `UNION`.
- **R11. Leaving rows out is always safe.** Whatever is missing is resolved lazily.
- **R12. A response whose `data` is an array carries matching rows, as today.**

---

## 5. Protocol

### 5.1 Request

Unchanged: `readOperation.data.readExpressions` lists what to fetch with the matching rows. No new property and no mode flag.

### 5.2 Response shape

| Response carries | `data` |
| --- | --- |
| Matching rows | an array of records, as today |
| The results of one read expression | `{ "readExpressions": ["location"], "rawData": [ …records… ] }` |

- `data.readExpressions` mirrors the request's property and holds exactly one entry: the expression (or path step) these rows answer.
- **Why `data` becomes an object for expression responses:** the serializer writes arrays as JSON arrays, so an extra property on the records array wouldn't survive serialization. The expression has to sit next to the records, not on them.
- The client tells the two apart with `Array.isArray(operation.data)`.
- The name of the records key (`rawData` here) is open (Q1).

### 5.3 Streamed sequence

```
worker                                   client
  run matches query ───────────────────▶ ReadUpdate   target=Event          data=[…]                         (may be batched)
  run one subquery per read expression, using the matching ids, in parallel where independent:
     traverse{type}  ──────────────────▶ ReadUpdate   target=Event          data={readExpressions:["traverse{type}"], …}
     location        ──────────────────▶ ReadUpdate   target=Location       data={readExpressions:["location"], …}
     participations  ──────────────────▶ ReadUpdate   target=Participation  data={readExpressions:["participations"], …}
       └ .party      ──────────────────▶ ReadUpdate   target=Party          data={readExpressions:["participations.party"], …}
  outstanding subqueries reach 0 ──────▶ ReadCompleted target=Event         data=[]                          (closes the sequence)
```

- **Each subquery is sent as soon as it returns.** The worker doesn't wait for, or combine, the other subqueries.
- **Closing:** the worker counts outstanding subqueries. When the count reaches zero, it sends a `ReadCompletedOperation` with an empty array. It never needs to know in advance which subquery finishes last. A worker that does know may send that last response as the `ReadCompletedOperation` itself; the client accepts both shapes there too.
- **Dependencies:** subqueries depend only on the matching rows' ids, so they can run in parallel. A nested path step runs after its parent step.
- **Every answered expression sends a response, even an empty one.** An empty response is how "none" is declared for a to-many relationship (§8).
- **Failures:** if the matches query fails, the read fails (`ReadFailedOperation`). If an expression's subquery fails, the worker logs it and sends no response for that expression. The client then leaves it unknown and resolves it lazily (R11), and the read still succeeds.
- **Consistency:** each subquery is its own statement, so under `READ COMMITTED` it sees its own snapshot. Where one consistent snapshot matters, run all subqueries in one `REPEATABLE READ` transaction on one connection. They then run one after another but are still streamed.

### 5.4 Example

```jsonc
// 1. matching rows
{ "type": "readUpdateOperation", "referrerId": "read-42", "target": "<Event descriptor>",
  "data": [
    { "id": "e1", "objectDescriptorId": "d-event", "type": "p2", "location": "l7",
      "notes": null, "knownNullProperties": {"notes": true}, "lastDataOperationId": "op-91" },
    { "id": "e2", "objectDescriptorId": "d-event", "type": "p2", "location": "l7",
      "notes": null, "knownNullProperties": null, "lastDataOperationId": "op-88" }
  ] }

// 2. to-one relationship to another table
{ "type": "readUpdateOperation", "referrerId": "read-42", "target": "<Location descriptor>",
  "data": { "readExpressions": ["location"],
            "rawData": [ { "id": "l7", "objectDescriptorId": "d-location", "name": "Clinic A", "knownNullProperties": null } ] } }

// 3. type chain (same class as the read: told apart by its readExpressions)
{ "type": "readUpdateOperation", "referrerId": "read-42", "target": "<Event descriptor>",
  "data": { "readExpressions": ["traverse{type}"],
            "rawData": [
              { "id": "p2", "objectDescriptorId": "d-event", "isType": true, "type": "p1", "knownNullProperties": null },
              { "id": "p1", "objectDescriptorId": "d-event", "isType": true, "type": null, "knownNullProperties": {"type": true} }
            ] } }

// 4. to-many: answering it means complete for e1 and e2 (e2 has none: known empty)
{ "type": "readUpdateOperation", "referrerId": "read-42", "target": "<Participation descriptor>",
  "data": { "readExpressions": ["participations"],
            "rawData": [ { "id": "pa1", "objectDescriptorId": "d-participation", "event": "e1", "knownNullProperties": null } ] } }

// 5. closing
{ "type": "readCompletedOperation", "referrerId": "read-42", "target": "<Event descriptor>", "data": [] }
```

In `e2`, `notes` is `NULL` without a marker key, so it is **unknown**, not a known null (R4). `target` is shown as a placeholder; it is serialized as today.

### 5.5 Property fetches use the same protocol

`fetchRawObjectProperty` reads one property of an object the client already holds. With this protocol:

- **Matching row:** the source object, with its primary key, the columns the expression needs (e.g. the foreign key for a to-one relationship) and its marker. That gives fresh foreign keys and known nulls for wiring at completion.
- **Expression response:** the destination rows.
- **`fetchRawObjectProperty` returns `object[propertyName]`** once the fetch resolves, instead of taking the result's first element. Its existing `fetchResult[0] === object` branch already does this.
- The special case in `addOneRawData`, where read-expression properties are set to `null` when `rawData` is null, is replaced by known nulls on the source row (to-one) and completeness (to-many, §8).
- **Deployment:** there is no mode flag, so clients and workers change together. Old clients expect destination rows as the result.

---

## 6. Client processing

```
handleReadUpdateOperation(operation):
  if !Array.isArray(operation.data):                    // expression response
      addRelatedRawData(stream, operation.data.rawData, operation)   // map and cache, never stream.addData
      remember operation.data.readExpressions[0] as answered on the stream
  else:                                                 // matching rows
      as today, BUT map them without the read's readExpressions
      (they are mapped at completion, once related objects are in the cache)

addRelatedRawData(stream, records, operation):
  for each record:
      same as addOneRawData (identify type, record snapshot, map) using operation.target,
      but WITHOUT stream.addData(object);
      register the mapping promise in _streamMapDataPromises(stream)   // so rawDataDone waits for it

handleReadCompletedOperation(operation):
  handleReadUpdateOperation(operation)                  // any rows it carries, in either shape
  for each matching object: map the read's readExpressions now, from its snapshot
      → the converters find related objects locally (fixes G3)
  for each answered to-many expression: mark it complete on every matching object (§8)
  rawDataDone(stream)                                   // resolves the fetch with the matching objects only
```

- **The wait happens in the client, in memory.** The worker streams freely, and the fetch's promise resolves only after `rawDataDone`, so callers never see objects before their relationships are wired.
- `addOneRawData` should be split so that mapping and adding to the stream are separate steps. `addRelatedRawData` then reuses the mapping step.
- Prototypes arriving through `traverse{type}` are mapped as ordinary objects. Instances read inherited values through them (document 2).

---

## 7. Known-object hints (request side)

Agreed: they travel in the read operation's **`hints`**, which is already serialized (without `rawDataService`).

```jsonc
"hints": { "knownObjectIds": { "d-event": ["p1", "p2"], "d-location": ["l7"] } }
```

- **Effect:** each subquery leaves out rows with those ids, and `traverse{…}` stops at them.
- **What the client must guarantee:** it lists an id only if it holds that object and, for traversed expressions, everything the traversal would reach from it (e.g. the whole type chain).
- **Matching rows are never affected.** A read's result never depends on hints.
- **Safety:** hints can only shrink a response; access policies still apply; the server may ignore hints.
- **Staleness without versions or push:** the client lists an object only up to a maximum age, measured by its own clock. A forced refresh omits the hint.
- **If the client evicts a listed object** while the read is in flight, it fetches it lazily.
- **Hints and completeness don't conflict.** Completeness of a to-many relationship is about which rows exist. A row left out because of a hint is still known to the client.
- **To check:** whether `DataQuery.hints` reaches the `ReadOperation` (`handleRead` doesn't appear to copy it).

---

## 8. Completeness of to-many relationships

| What the client received for a to-many expression | Effect at completion |
| --- | --- |
| An expression response (possibly empty, possibly split) | Complete for **every matching object**. Each one's collection resolves from the cache, and an empty collection is a **known empty** collection. |
| No response (the subquery failed or wasn't run) | Unknown: accessing the property fetches it. |

- This is the read-time counterpart of document 1, §5.4. To-one relationships need nothing extra: the referrer's foreign key and marker already say value, known null or unknown.
- **Caps:** if the server ever caps how many related rows it returns, a capped response is no longer complete, and the response will need to say so. That's deferred with the caps themselves (Q3).

---

## 9. Generating it in PostgreSQL

The matches query runs first and is streamed. Each read expression then becomes one subquery, parameterised by the matching ids.

```sql
-- 1. matches (streamed, batched if batchSize is set)
SELECT * FROM "Event"
WHERE  /* criteria AND read policy */
ORDER  BY "startDate" LIMIT $sizeLimit;

-- 2a. traverse{type}: follows ids only, so UNION stops on duplicates
WITH RECURSIVE typeIds(id) AS (
  SELECT unnest($matchTypeIds::uuid[])                 -- distinct non-null "type" values of the matching rows
  EXCEPT SELECT unnest($knownEventIds::uuid[])
  UNION
  SELECT t."type" FROM "Event" t JOIN typeIds ti ON t.id = ti.id
  WHERE  t."type" IS NOT NULL AND t."type" <> ALL($knownEventIds)
)
SELECT t.* FROM "Event" t JOIN typeIds USING (id)
WHERE  t.id <> ALL($matchIds)                          -- R5
  /* AND read policy for Event */;

-- 2b. location (to-one)
SELECT l.* FROM "Location" l
WHERE  l.id = ANY($matchLocationIds) AND l.id <> ALL($knownLocationIds)
  /* AND read policy for Location */;

-- 2c. participations (to-many, inverse foreign key): always answered, even with no rows
SELECT p.* FROM "Participation" p
WHERE  p."event" = ANY($matchIds)
  /* AND read policy for Participation */;

-- 2d. participations.party (nested: runs after 2c, using its party ids)
SELECT pa.* FROM "Party" pa
WHERE  pa.id = ANY($participationPartyIds) AND pa.id <> ALL($knownPartyIds);
```

- **Parameters come from the worker**, which takes the ids from the matching rows it has already received. That's what lets subqueries run independently and stream.
- Each subquery's result goes out through `responseOperationForReadOperation(readOperation, null, { readExpressions: [expression], rawData: rows }, true, destinationDescriptor)`.
- **Covering indexes make id-only traversal cheap**, e.g. `PRIMARY KEY (id) INCLUDE ("type")` (document 2).
- **Alternative:** one statement with every part as a CTE needs only one database round trip and gives one consistent snapshot. But the worker then waits for every part before sending anything. Streamed subqueries are the default.

---

## 10. Changes to mod

| # | Where | Change |
| --- | --- | --- |
| 1 | Response operations | Expression responses: `data = { readExpressions: [expression], rawData: [...] }`. Matching rows keep `data = [...]` |
| 2 | `RawDataService.responseOperationForReadOperation` | Accept that shape for `data` (it currently wraps anything that isn't an array into an array) |
| 3 | `RawDataService.handleReadUpdateOperation` | Route on `Array.isArray(operation.data)`; expression responses go to `addRelatedRawData`; matching rows are mapped without `readExpressions` |
| 4 | `RawDataService.addOneRawData` | Separate "map" from "add to stream" |
| 5 | `RawDataService.handleReadCompletedOperation` | Map the read expressions on matching objects, mark answered to-many expressions complete, then `rawDataDone` |
| 6 | `RawDataService.fetchRawObjectProperty` | Return `object[propertyName]` after the fetch resolves (§5.5) |
| 7 | `RawDataService.handleRead` | Make sure `DataQuery.hints` reaches `readOperation.hints`; add `knownObjectIds` |
| 8 | `RawDataService.handleReadOperation` (doc comment) | Describe the streamed protocol and the closing `ReadCompletedOperation` |
| 9 | `DataOperation.deserializeSelf`, `defaultOwnRawDataTypeIdentificationCriteriaForObjectDescriptor` | Resolve `target`, and identify subclass rows, by `objectDescriptorId` |
| 10 | PostgreSQL data service | Matches query, then one subquery per read expression (§9); translate `traverse{…}`; answer every expression even when it's empty; count outstanding subqueries and close the sequence |

---

## 11. Testing

1. **R1 / G1:** objects reached through read expressions never appear in the result.
2. **G2:** prototypes reached through `traverse{type}` never appear in the result.
3. **G3 / R6:** whatever the order responses arrive in, mapping triggers no fetch for related objects, and the fetch resolves with every relationship wired.
4. **R12:** responses whose `data` is an array behave as today.
5. **§5.5:** `fetchRawObjectProperty` returns the same values as today for to-one, to-many, empty and null properties.
6. **R4:** partial related rows don't overwrite known values; marked nulls become `null`, unmarked ones stay unknown.
7. **Streaming:** responses are sent before slower subqueries finish; the closing `ReadCompletedOperation` arrives last, also when it's empty.
8. **Failures:** a failed expression subquery leaves that relationship unknown (lazy) and the read succeeds; a failed matches query fails the read.
9. **§7:** hints leave out exactly the listed objects and stop traversal there.
10. **§8:** an answered to-many expression is complete for every matching object, including those with no rows; an unanswered one stays unknown.
11. **R8:** a related object the user can't read is not sent, and its lazy fetch is denied.
12. **R10:** a corrupted cyclic type chain terminates.

---

## 12. Open questions

| # | Question | Default proposed |
| --- | --- | --- |
| Q1 | Key for the records in an expression response (`rawData`?); should matching-row responses move to the same object shape later? | `rawData`; keep arrays for matching rows for now |
| Q2 | Grammar of `traverse{…}` combined with nested paths in `readExpressions` | Defined with the FRB `traverse` operator |
| Q3 | Caps on related rows (and how a capped response says it's partial), and on hint size | Measure first; start without caps |
| Q4 | Run subqueries in one `REPEATABLE READ` transaction by default? | No: stream with `READ COMMITTED`; opt in per read where consistency matters |
