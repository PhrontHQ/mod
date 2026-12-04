# 2. Type Inheritance in PostgreSQL (v3)

Status: draft v3.2 for internal review
Changes since v3.1: `jsonb` marker syntax; streamed responses per read expression (document 1.2 v4); B1 resolved.
Depends on: **1** Three-state values and layered lookups; **1.2** Read results with included objects
Replaces: the type-resolution parts of *Known Nulls and Type Resolution in PostgreSQL* (v2). The pre-resolved prototype table is deferred (§9).

Constraints for this version:
- no caching in workers;
- no push of changes to clients;
- no versions on objects or on the model.

---

## 1. Model rules

- **T1. A type belongs to the same class.** `type` points to an object of the same class, so the type chain stays within one table (or within the table storing that class and its subclasses).
- **T2. Only prototypes can be types.** If `x.type = t`, then `t.isType` must be true. Enforced on write.
- **T3. Type chains have no cycles.** When setting `x.type = t`, walk up from `t` to the root (`traverse{type}`). If you reach `x`, reject the write.
- **T4. No dangling types.** Deleting a prototype, or setting its `isType` to false, is rejected while it still has instances. Archive it instead.
- **T5. `typeInstances` is the inverse of `type`.** It holds every object whose `type` is this one: prototypes and operational instances alike. `subtypes` = `typeInstances.filter{isType}`.
- **T6. Inheritance is delegation (document 1, §2).** Instances store only their own values. Properties not set locally keep reflecting the type's current value.

## 2. Storage

- **Own values only.** Inherited values are never written to an instance's row (document 1, L2 and L3).
- **The three states** use the `jsonb` marker column (document 1, §5).
- **`objectDescriptorId`** on every row identifies the row's class. It is the descriptor's `uniqueId`, a UUID stored in its `.mjson` file, so it is unique across databases and survives module renames. It replaces `fullModuleId` in `rawDataTypeIdentificationCriteria` (document 1.2, §10).
- **`lastDataOperationId`** on every row: the last data operation that wrote it (`DataObject.lastDataOperation`). Nothing in this document depends on it.
- **Covering indexes for id-only traversal:**
  ```sql
  -- id → type without reading the table (index-only scans), using the primary key itself
  ALTER TABLE "Event" ADD PRIMARY KEY (id) INCLUDE ("type");   -- or rebuild the existing primary key this way
  -- reverse: prototype → instances (typeInstances, and the T3/T4 checks)
  CREATE INDEX "Event_type_id" ON "Event" ("type") INCLUDE (id);
  ```
  Index-only scans depend on the table being vacuumed regularly. `type` rarely changes, so including it in the index costs little in update performance.

## 3. Fetching types with the result

Every read of a class whose objects can have a type includes the type chains of its matching objects, in the same round trip (document 1.2):

- The data service adds `traverse{type}` to the read's `data.readExpressions`.
- The worker streams the matching rows, then runs the `traverse{type}` subquery with the matching rows' `type` ids. It follows ids only, with `UNION`, so it terminates even on a corrupted cyclic chain (document 1.2, §9).
- Prototypes arrive in an **expression response**: a `ReadUpdateOperation` with `target` = the read's own type and `data = { readExpressions: ["traverse{type}"], rawData: [...] }`. They may arrive after the matching rows. The client wires `type` at completion, so callers always see the chain in place. Prototypes are never added to the result, even though they share the read's target.
- **TR1. Every fetch of such a class includes chains**, including fetching a prototype directly to edit it. That guarantees every prototype in memory has its whole chain in memory, which client hints rely on (§4).

## 4. Client hints for types

The client sends the ids of prototypes it already holds in the read operation's `hints` (document 1.2, §7):

```jsonc
"hints": { "knownObjectIds": { "d-event": ["p1", "p2", "p9"] } }
```

- The server stops `traverse{type}` at listed ids. Because of TR1, their chains are already in memory.
- Once a client holds the prototypes it uses, **most reads return no type rows at all**: the `traverse{type}` subquery returns nothing, and its expression response is empty.
- Hints are safe (they can only shrink a response) and the server may ignore them.
- **Staleness without versions or push:** a listed prototype isn't refreshed. The client lists a prototype only up to a maximum age, measured from when it fetched it (H2).
- **A prototype moved under another parent** in the meantime: its new parent may not be included. The client fetches it lazily on first access, so the result is correct at the cost of one round trip.

## 5. Resolution in the runtime

Prototypes are ordinary objects in memory, so resolution is a walk through them, with no database access:

```
get(instance, p):
  own = instance.ownState(p)
  if own is VALUE:      return value
  if own is KNOWN_NULL: return null
  if p comes from an origin and that origin hasn't been asked: fetch (document 1, §7)
  t = instance.type
  if t is unknown or null: return undefined
  if t isn't loaded: fetch t lazily, with its chain (TR1)
  inherited = get(t, p)                       // the same function, one level up
  if p mergesTypeValue: return merge(inherited, own map)   // own keys win; null keys remove inherited ones
  return inherited
```

- **Memoization:** resolved values can be cached per object and property. Invalidate when the object's own value changes or anything up its chain changes.
- **Own vs inherited is always distinguishable.** An editor can show "inherited from X" or "overridden", and saving writes own values only.
- **Bindings (B1, resolved):** property descriptors can be defined as expressions, and mod already reacts to changes within an instance's prototype chain. When a prototype's property changes (an edit, or a refetch), bindings on instances that inherit it, at any depth, are notified with the existing mechanisms.
- **Live preview of unsaved prototype edits comes free.** Instances read through the edited prototype object, so a change shows up immediately in the same runtime.

## 6. Querying inherited values (no worker cache)

Criteria evaluated in the database can't see inherited values directly. For each query that filters, sorts or aggregates on an inherited property, the worker loads what it needs **for that query only**.

**Step 1. Load a narrow slice of the class's prototypes**, inside the worker:
```sql
SELECT id, "type", "col", "knownNullProperties"
FROM   "Event"
WHERE  "isType" /* AND read policy */;
```
Only the columns the query references are loaded. Even with per-organization prototypes (thousands of rows), this is a small query.

**Step 2. Resolve in JavaScript** with the same resolver as §5, giving each prototype's resolved value for `col`.

**Step 3. Run the main query** in one of three forms:

| The query… | How |
| --- | --- |
| **filters** on an inherited value | Compute `$matchingTypeIds` (prototypes whose resolved value matches) and split the filter, which keeps it index-friendly. |
| **sorts or aggregates** on an inherited value | Send the resolved values as a temporary table in parameters, for that query only. |
| is something else (complex expressions across relationships) | Evaluate in memory after fetching. |

```sql
-- filter
SELECT … FROM "Event" i
WHERE  i."col" < $1
   OR (i."col" IS NULL
       AND NOT coalesce(i."knownNullProperties" ? 'col', false)
       AND i."type" = ANY($matchingTypeIds));

-- sort or aggregate
SELECT …
FROM   "Event" i
LEFT JOIN unnest($typeIds::uuid[], $resolvedCol::text[]) AS tr(id, "col") ON tr.id = i."type"
ORDER  BY CASE WHEN i."col" IS NOT NULL OR coalesce(i."knownNullProperties" ? 'col', false)
               THEN i."col" ELSE tr."col" END;
```

**The three-state predicates** in criteria (`p == null`, `p.defined()`, `isUndefined`, …) apply to the **resolved** value and translate as in document 1, §6.3. For example, `p == null` matches instances whose own value is known null, plus instances whose own value is unknown and whose type resolves to known null.

**Merged maps** (`mergesTypeValue`): send the resolved prototype maps as a `jsonb[]` parameter in the same way, and combine them in SQL: `jsonb_strip_nulls(coalesce(tr.map, '{}') || i.map)`. `jsonb_strip_nulls` also removes `null`s nested deeper inside values, which is fine for `Range<Duration>` entries.

**Q-SEC. The client must never supply `$matchingTypeIds` or resolved values.** If an access policy depends on an inherited value, trusting the client would let it bypass the policy. The worker always computes them.

## 7. Saving

- **Prototype saves cost what any save costs.** There is no derived data to recompute, and instances are never touched.
- **On write, check** T2 (the type is a prototype), T3 (no cycle; walk up using the covering index) and T4 (no instances left when deleting or un-typing).
- **Effect on readers:** the next read that includes the prototype (or the next refresh after a hint expires) sees the change. Live push comes later.

## 8. Cost model

*N* matching rows; *A* ancestors not already held by the client; *P* prototypes in the class.

| Operation | Database work | Round trips (client ↔ worker) |
| --- | --- | --- |
| Read *N* instances | matches query + one `traverse{type}` subquery (*A* rows, often 0 with hints), id-only traversal on the covering index | 1 (streamed: matching rows, then one response per read expression, then a closing operation) |
| Get an inherited value in the runtime | none (walk through objects in memory) | 0 |
| Filter, sort or aggregate on an inherited value | Narrow load of *P* prototypes + the main query | 1 (2 database queries inside the worker) |
| Save an instance or a prototype | as any object, plus the T2–T4 checks | as today |

## 9. Deferred optimisation: a pre-resolved prototype table

A table per class holding each prototype's fully resolved values would let SQL join inherited values directly. It would remove step 1 of §6 and the temporary table for sorting and aggregating.

It is **deferred** because:
- it needs extra work on every prototype save: fetching and recomputing all prototypes below the changed one, under a lock per class;
- it needs rebuild and verification jobs, and its rows go stale like any cache.

Revisit it only if measurement shows that queries on inherited values outgrow §6.

## 10. Testing

1. **Resolution:** own value / known null / unknown × depth 0–3, matching document 1's layer tests.
2. **Merged maps:** key override, inheritance, `null` key removal, whole-property known null.
3. **One round trip:** reading *N* instances with uncached types makes exactly one request. Prototypes arrive in an expression response, are wired by the time the fetch resolves whatever the arrival order, and never appear in the result.
4. **Hints:** with every prototype held, no type rows are returned; a prototype moved under a new parent resolves through a lazy fetch.
5. **Queries:** the split filter, the temporary-table sort and in-memory evaluation all give the same results as resolving every object in JavaScript, including for `p == null`, `p.defined()` and `isUndefined`.
6. **Q-SEC:** a client-supplied `$matchingTypeIds` is ignored.
7. **T2–T4:** a non-prototype type, a cycle and deleting a prototype that still has instances are all rejected.
8. **Bindings:** editing a prototype's property notifies bindings on inheriting instances, including instances two levels down.

## 11. Open decisions

| # | Decision | Default proposed |
| --- | --- | --- |
| H1 | Maximum hint size per read | Measure first; start without a cap |
| H2 | How long the client keeps listing a prototype in hints | A per-application setting; e.g. minutes for editing tools, longer for read-mostly screens |

Resolved: **B1** (§5).
