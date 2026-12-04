# Known Nulls in PostgreSQL: the Marker Column Strategy

Status: draft for internal review
Scope: mod's PostgreSQL raw data service (storage, mapping, SQL generation), with effects on the JavaScript data layer
Related: *Control Centers, Pillars and KPIs* design (rule 6: unset vs. set to nothing; rule 9: `mergesTypeValue`; rule 10: inherited values can be queried)

---

## 1. Problem

mod's JavaScript runtime gives a property **three states**:

| JS state | Meaning |
| --- | --- |
| `undefined` | **Unknown**: not fetched yet, or not set locally. Reading it may trigger a fetch, or a lookup through `type`. |
| `null` | **Known to be nothing**: we know for a fact there is no value. Reading it must not trigger anything. |
| a value | Known value. |

PostgreSQL has **two**: a value, or `NULL`. When an object is saved and read back, `null` and `undefined` both become `NULL`. The distinction is lost, and every known null comes back as unknown.

This causes two problems.

### 1.1 Type-chain inheritance can't be overridden to nothing

With prototype-chain defaulting, `undefined` means "go ask the type" and `null` means "deliberately empty; do not inherit". If an instance overrides an inherited value with `null`, it is stored as `NULL`. When read back, the instance inherits the prototype's value again, which silently undoes the override.

### 1.2 Data cached from another origin is fetched from it again and again

When data comes from another origin (an external system behind its own data service) and is cached in PostgreSQL, a property the origin reported as `null` is stored as `NULL`. On the next read it looks unknown, so mod asks the origin's data service again and gets `null` again, every time. Known nulls never get cached; only non-null values do. The result is repeated round trips to the origin, extra latency and extra load on systems we don't control.

### 1.3 One fix for both

Both problems are the same thing: **the database cannot record "known to be nothing."** The fix is to store that knowledge explicitly, in a way that doesn't change the meaning of the columns themselves.

---

## 2. Decision

**Every table gets a single marker column listing the properties known to be null on that row:**

```sql
"knownNullProperties" text[]   -- NULL when the row has no known nulls
```

A property is **known null** on a row if and only if its name is in `"knownNullProperties"` (and its column, if it has one, is `NULL`).

This is the **only** mechanism for whole-property known nulls. A second, type-specific mechanism would be added only where a native representation is both available and much faster than the marker column. No such case was found (see §3.2).

---

## 3. Alternatives considered

### 3.1 A "nothing" value for each type

The idea is to store a reserved value meaning "known nothing" in each column, e.g. the nil UUID, `''`, `NaN`.

| PostgreSQL type | Candidate | Problem |
| --- | --- | --- |
| `uuid` | nil UUID (all zeros) | Collides in unique indexes. |
| `text` / `varchar` | `''` | A real empty string can no longer be stored; collides in unique indexes. |
| `numeric` / `float8` | `'NaN'` | Turns aggregates mod pushes down (`AVG`, `SUM`) into `NaN`. |
| `integer` / `bigint` | none | Every value can be real (e.g. a KPI target of 0 defects). |
| `boolean` | none | There's no third value besides `NULL`. |
| `interval` (Duration) | none | No spare value. |
| `timestamptz` | `'-infinity'` | Clashes with open-ended time ranges. |
| enum types | extra member | Pollutes the enum itself. |
| `jsonb` | JSON `null` | Works (built in). |
| arrays | `'{}'` | Works: an empty collection is a natural known value. |
| range types | `'empty'` | Works (built in). |

Several native types have no spare value at all, so a generic mechanism is needed anyway. Typed values could only be justified as a performance optimisation on top of it.

### 3.2 Performance: typed values vs. the marker column

| Operation | Typed "nothing" value | Marker column | Result |
| --- | --- | --- | --- |
| Reading a resolved value | `NULLIF(COALESCE(own.col, tr.col), <nothing value>)` | `CASE WHEN own.col IS NOT NULL OR own."knownNullProperties" @> '{col}' THEN own.col ELSE tr.col END` | Negligible difference. The array is checked only when `own.col` is `NULL`, and it's itself `NULL` on almost every row. |
| Filtering on a value (`=`, `<`, …) | uses the column's index | uses the same index | Same query plan. |
| Filtering on "known null" | `own.col = <nothing value>` can use the column's index | `"knownNullProperties" @> '{col}'` can use a GIN index | Same, given a GIN index (§8). Rare query anyway. |
| Storage | a value on explicit-null rows | one bit in the null bitmap on most rows | Negligible either way. |
| Writes | converter swaps values | converter keeps the array up to date | Negligible either way. |

Typed values are not much faster for any operation, so only the marker column is used.

### 3.3 Other alternatives

- **A companion boolean column per property** (`"col__isKnownNull"`): doubles the number of columns, and every schema change needs a matching column. Rejected.
- **A bitmask of column positions**: compact, but breaks when columns are added, removed or reordered. Rejected in favour of property names, which change only on explicit renames (§10).
- **Storing everything as JSONB**: loses native types, indexing and range operators. Rejected; mod uses native typed columns on purpose.

---

## 4. Semantics

### 4.1 Row-level states

For a property `p` on a row:

| Column `p` | `p` listed in `"knownNullProperties"` | State | JS value after read |
| --- | --- | --- | --- |
| non-`NULL` | no | **Known value** | the value |
| `NULL` | yes | **Known nothing** | `null` |
| `NULL` | no | **Unknown** | `undefined` (may trigger a lookup) |
| non-`NULL` | yes | **Invalid.** Rejected on write (invariant I1). | n/a |

### 4.2 Invariants

- **I1.** If `p` is listed in `"knownNullProperties"`, column `p`, when it exists, is `NULL`.
- **I2.** `"knownNullProperties"` lists only property names defined on the row's object descriptor.
- **I3.** No duplicates. If the list would become empty, store `NULL`, not `'{}'`, so "no known nulls" is stored one way only.
- **I4.** The marker records **whole-property** state only. Keys deliberately removed inside a merged map (`mergesTypeValue`) are stored as JSON `null` inside the map value (§6.3), not in the marker.

mod enforces these when writing. The database is an implementation detail mod controls, so no constraint is required. For development and test environments, I1 can be checked with a generated `CHECK` constraint per column:

```sql
ALTER TABLE "Event" ADD CONSTRAINT "Event_knownNull_scheduledTimeRange"
  CHECK (NOT coalesce("knownNullProperties" @> '{scheduledTimeRange}', false)
         OR "scheduledTimeRange" IS NULL);
```

### 4.3 Properties without a column

The marker stores **names**, not column positions, so it can also record knowledge about properties that have no column on the row. One example is a to-many relationship stored as foreign keys on the related rows (`organization.memberships`). Listing `memberships` means "we know this organization has none", so an empty result is a known empty set, not a cache miss. Without the marker, an empty inverse query can't distinguish the two.

For to-many relationships stored as array columns (`uuid[]`), `'{}'` is already a known empty value. It's non-`NULL`, so it stops inheritance and needs no marker.

---

## 5. Converting between JavaScript and PostgreSQL

This conversion happens in the PostgreSQL raw data service's mapping step (object ↔ raw data).

### 5.1 Writing a property to a row

| JS value written | Column `p` | `"knownNullProperties"` |
| --- | --- | --- |
| a value | the value | remove `p` |
| `null` | `NULL` | add `p` |
| `undefined` (cleared, to inherit again or become unknown) | `NULL` | remove `p` |

The marker column is written whenever any property in it changes. When the last name is removed, it's set to `NULL` (I3).

```sql
-- set p to null
UPDATE "Event"
SET    "p" = NULL,
       "knownNullProperties" = CASE
            WHEN "knownNullProperties" @> '{p}' THEN "knownNullProperties"
            ELSE array_append(coalesce("knownNullProperties", '{}'), 'p') END
WHERE  id = $1;

-- set p to a value
UPDATE "Event"
SET    "p" = $2,
       "knownNullProperties" = nullif(array_remove("knownNullProperties", 'p'), '{}')
WHERE  id = $1;
```

### 5.2 Reading a property from a row

| Column `p` | Marker | JS value |
| --- | --- | --- |
| non-`NULL` | n/a | the value |
| `NULL` | lists `p` | `null`, and `p` is treated as **fetched**: no lookup, no trigger |
| `NULL` | doesn't list `p` | `undefined` (unknown; resolve per §6) |

**Partial reads.** Every `SELECT` mod generates must include `"knownNullProperties"`, even when the query reads only a subset of properties (`readExpressions`). Otherwise known nulls in the columns it did read come back as unknown. Add the marker column to each mapping's always-read properties (`requisitePropertyNames`).

---

## 6. Resolution order

### 6.1 For one property of one object (JavaScript)

1. **Own value** on the object → return it.
2. **Own known null** (`null`) → return `null`. Stop: no lookup through the type, no origin fetch.
3. **Unknown, and the property comes from an origin that hasn't been asked yet** → fetch from the origin data service and store the result per §5.1. The origin returns either a value or a known null. Then go back to step 1.
4. **Unknown, and the object has a `type`** → resolve through the type chain, applying steps 1–4 to each prototype in turn. With `mergesTypeValue`, combine the maps per §6.3.
5. Otherwise → `undefined`.

> **Open decision (D1): what an origin's `null` means.** By default, an origin's `null` becomes a known null, which stops type inheritance. The origin is the authority for the data it provides. If some mapping wants an origin's `null` to fall back to type defaults instead, that mapping must declare it explicitly, e.g. with a per-property flag on the mapping. Decide whether that flag is needed now.

### 6.2 Pre-resolved prototype table

Prototypes are few and rarely change, so their fully resolved values are stored in a sibling table per class:

```sql
CREATE TABLE "Event__typeResolved" (LIKE "Event" INCLUDING DEFAULTS);
-- same columns as the base table, including "knownNullProperties",
-- holding each prototype's fully resolved values
```

**The JavaScript resolver writes this table.** When any prototype changes (`isType = true`), mod resolves that prototype and every prototype below it with the same code that resolves objects at runtime, and writes the results in the same transaction. This keeps a single implementation of the resolution rules; the SQL side only has to do a one-hop lookup. Recomputing it inside PostgreSQL with a recursive CTE is possible but would duplicate the rules, which is exactly what this avoids.

Cycles: when setting `x.type = t`, walk up from `t` to the root. If you reach `x`, reject the write. No maximum depth is needed: depth doesn't affect query cost, only the (rare, small) refresh.

### 6.3 Resolved view (SQL, one hop)

mod generates one view per table from its object descriptor:

```sql
CREATE VIEW "Event__resolved" AS
SELECT
  i.id,
  i."type",

  -- ordinary property
  CASE WHEN i."scheduledTimeRange" IS NOT NULL
         OR i."knownNullProperties" @> '{scheduledTimeRange}'
       THEN i."scheduledTimeRange"
       ELSE tr."scheduledTimeRange" END                         AS "scheduledTimeRange",

  -- map property with mergesTypeValue = true (stored as jsonb)
  CASE WHEN i."knownNullProperties" @> '{participationStatusExpectedTimeOffsets}'
         THEN NULL                                              -- whole property known null
       WHEN i."participationStatusExpectedTimeOffsets" IS NULL
         THEN tr."participationStatusExpectedTimeOffsets"       -- unknown: inherit
       ELSE jsonb_strip_nulls(
              coalesce(tr."participationStatusExpectedTimeOffsets", '{}'::jsonb)
              || i."participationStatusExpectedTimeOffsets")    -- own keys win; null keys remove inherited ones
  END                                                           AS "participationStatusExpectedTimeOffsets",

  -- resolved known-null list: own marker, plus the prototype's marker for properties still unset on the instance
  nullif(array_remove(ARRAY[
    CASE WHEN i."scheduledTimeRange" IS NULL
          AND (i."knownNullProperties" @> '{scheduledTimeRange}'
               OR tr."knownNullProperties" @> '{scheduledTimeRange}')
         THEN 'scheduledTimeRange' END,
    CASE WHEN i."knownNullProperties" @> '{participationStatusExpectedTimeOffsets}'
           OR (i."participationStatusExpectedTimeOffsets" IS NULL
               AND tr."knownNullProperties" @> '{participationStatusExpectedTimeOffsets}')
         THEN 'participationStatusExpectedTimeOffsets' END
    -- … one entry per property
  ], NULL), '{}')                                               AS "knownNullProperties"

FROM "Event" i
LEFT JOIN "Event__typeResolved" tr ON tr.id = i."type";
```

Notes:
- **Reads and criteria go through the view; writes go to the base table.** Only an instance's own values are ever stored, and inherited values are never copied onto it.
- `jsonb_strip_nulls` also removes `null`s nested deeper inside values. That's acceptable for `Range<Duration>` entries; review it for any other merged map.
- Using `@>` rather than `= ANY` lets a GIN index on the marker be used where it matters (§8).

---

## 7. Origin caching

### 7.1 Read path

| Local state of `p` | Action |
| --- | --- |
| known value | return it, no origin call |
| known null | return `null`, **no origin call** (this fixes §1.2) |
| unknown | call the origin; store the value, or a known null |

### 7.2 Refreshing and invalidating

- **When the origin sends an update**, write each property it includes per §5.1. A property that became non-null is removed from the marker; one that became null is added. Properties the update doesn't include are left alone, so a partial update never erases what we already know.
- **To force a property to be fetched again**, set its column to `NULL` and remove it from the marker, so it becomes unknown.
- **Known nulls are cache entries.** They expire under the same rules as cached values. This design adds no separate time-to-live.

### 7.3 Backfill (optional)

`DataObject.originDataSnapshot` holds the latest snapshot received from each origin. For rows that have one, the properties the origin reported as null can be computed from it and backfilled into the marker. That stops the repeated origin calls immediately for existing data instead of waiting for each row to be re-fetched.

---

## 8. Querying and indexing

### 8.1 Splitting resolved filters

An index can't span an instance row and its prototype's row, so the criteria translator splits each filter on a resolved property into two parts, each of which can use an index:

```sql
-- the instance's own value
SELECT … FROM "Event" i
WHERE  i."col" < $1
UNION ALL
-- the inherited value (the matching prototypes come from the small pre-resolved table)
SELECT … FROM "Event" i
WHERE  i."col" IS NULL
  AND  NOT coalesce(i."knownNullProperties" @> '{col}', false)
  AND  i."type" = ANY($matchingTypeIds);  -- SELECT id FROM "Event__typeResolved" WHERE "col" < $1
```

### 8.2 Indexes

| Index | When |
| --- | --- |
| The usual index on the column | as today |
| Index on `"type"` | **on every table whose rows can have a type** (essential) |
| Partial index `("type") WHERE "col" IS NULL` | optional, on columns that are filtered often and usually inherited |
| `GIN ("knownNullProperties")` | optional, only if "is known null" queries are common |

### 8.3 Criteria semantics

Criteria need distinct predicates for the three states:

| Intent | Resolved-view SQL |
| --- | --- |
| has a value | `col IS NOT NULL` |
| known nothing | `"knownNullProperties" @> '{col}'` |
| unknown | `col IS NULL AND NOT coalesce("knownNullProperties" @> '{col}', false)` |

> **Open decision (D2): what `== null` means in criteria.** `p == null` must translate to SQL so that it gives the same result as when the criterion runs in JavaScript (FRB). That's either "known nothing" only, or "known nothing or unknown". Check FRB's equality behaviour for `null` and `undefined`, and fix the translation to match.

---

## 9. Merged maps (`mergesTypeValue`)

- The marker handles the **whole property**: listing it in the marker makes the entire map known null, with no merging.
- Inside the map, a key with a JSON `null` value removes that key from what's inherited.
- Resolution, from the root prototype down: the prototype's resolved map, with the instance's own map applied on top; own keys win and `null` keys are removed (§6.3).

---

## 10. Schema changes and migration

- **Adding the column** is a fast, metadata-only change in PostgreSQL:
  ```sql
  ALTER TABLE "Event" ADD COLUMN "knownNullProperties" text[];
  ```
  No backfill is required. Existing `NULL`s read as unknown, which is exactly how they behave today. Known nulls build up as rows are re-fetched (or immediately, with §7.3).
- **Renaming a property** must also rename it in the marker:
  ```sql
  UPDATE "Event"
  SET    "knownNullProperties" = array_replace("knownNullProperties", 'oldName', 'newName')
  WHERE  "knownNullProperties" @> '{oldName}';
  ```
- **Removing a property** must remove it from the marker (`array_remove`, then turn `'{}'` into `NULL`).
- **Use the marker column on every table**, not only tables with types or origin data. The cost is negligible, and having it everywhere keeps the SQL generator and converter free of special cases.

---

## 11. Testing

One set of test fixtures, run against both resolvers:

1. **States:** every combination of the instance's own state × its prototype's state (value / known null / unknown), across 0–3 type levels. Each combination's JavaScript result must equal its result through the SQL view.
2. **Merged maps:** own-key override, inherited keys, `null` key removal, the whole property known null, and a prototype map that is known null.
3. **Round trip:** write `null`, read it back, and get `null` (not `undefined`); write `undefined`, read it back, and get `undefined`.
4. **Origin cache:** a property the origin reported as null is fetched from the origin **once**. Later reads return `null` without calling the origin. An origin update to a value removes the marker.
5. **Partial reads:** a query with limited `readExpressions` still returns known nulls correctly.
6. **Invariants:** writing a value for a property listed in the marker removes it from the marker; removing the last entry sets the marker to `NULL`; setting a type that would create a cycle is rejected.

---

## 12. Open decisions

| # | Decision | Default proposed |
| --- | --- | --- |
| D1 | Does an origin's `null` stop type inheritance, or fall back to the type? | Stops it (known null). Fallback only if a mapping declares it. |
| D2 | What `== null` means in criteria translation | Match FRB's evaluation in JavaScript; verify. |
| D3 | Column name | `"knownNullProperties"` (renamed from the earlier working name `explicitNulls`, because the column now covers origin caching too) |
| D4 | Do known nulls need their own expiry for origin caching? | No; they follow the same rules as cached values. |

D1: if an origin returns null, does that stop type inheritance? The document defaults to yes, unless a mapping declares otherwise.
D2: what == null in criteria should translate to in SQL. It has to give the same result FRB gives in JavaScript, and I'd need you to confirm how FRB compares null and undefined.
D3: the column name. I renamed explicitNulls to knownNullProperties because it now covers caching as well.
D4: whether known nulls need their own expiry rules. The default is no; they follow the same rules as cached values.