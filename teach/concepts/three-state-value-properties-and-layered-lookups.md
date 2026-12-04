# 1. Three-State Value Properties and Layered Lookups

Status: draft v3 for internal review
Changes since v2: the marker column is now a `jsonb` object (keys = property names) instead of `text[]` (§5, §8).
Supersedes: the marker-column parts of *Known Nulls and Type Resolution in PostgreSQL* (v2)
Related documents:
- **1.2** Read results with included objects
- **2** Type inheritance in PostgreSQL
- **3** Branching, storage layout and the operation log (future)

---

## 1. Three states

mod's JavaScript runtime gives every property three states:

| State | JS value | Meaning | Reading it… |
| --- | --- | --- | --- |
| **Unknown** | `undefined` | Not fetched, or no value at this layer | may fall through to the next layer (§3) or trigger a fetch |
| **Known null** | `null` | Known for a fact to have no value | stops: returns `null`, triggers nothing |
| **Value** | the value | Known value | stops: returns the value |

PostgreSQL has two: a value, or `NULL`. Unless the database records the difference, every known null comes back as unknown after a save and a read.

### 1.1 Problems this causes today, and later

1. **Type inheritance:** an instance that overrides an inherited value with `null` inherits it again after a round trip (document 2).
2. **Origin caching:** a property an origin reported as `null` looks unknown on the next read, so mod asks the origin again, and again.
3. **Partial reads:** a read that fetched only some properties must not make the ones it didn't fetch look known (§5.3).
4. **Branching (future):** "cleared in this branch" must not fall through to main (document 3).

All four are the same thing: **the database cannot record "known to be nothing"**.

---

## 2. Terminology: delegation, not copy-on-write

The model mirrors JavaScript's `Object.create(source)`. Values set locally win, and anything not set locally is looked up from the next layer. This is **delegation** (also called *differential inheritance*): each layer stores only how it differs from the next.

It is **not copy-on-write.** Copy-on-write copies the whole object on its first write, after which the copy is independent. Here, properties a layer hasn't set **keep reflecting the next layer's current value**.

There is one difference from JavaScript to keep in mind. In JavaScript, `obj.x = undefined` creates an own property that hides the prototype's value. In mod, **writing `undefined` means "no own value" and is equivalent to `delete obj.x`**: the property falls through again. Writing `null` is the explicit "nothing here".

---

## 3. Layered lookups

A property's value comes from **the first layer that knows it**. A layer either knows the property (a value or a known null) or doesn't (unknown), and unknown falls through to the next layer.

| # | Layer | Knows when… | Falls through to | Document |
| --- | --- | --- | --- | --- |
| 1 | Branch rows *(future)*, nearest first | the branch, or an ancestor branch, wrote this property | the parent branch, …, then main's row | 3 |
| 2 | Own row (main) | the object has a value or a known null | origin, then type | this one |
| 3 | Origin | the origin has been asked and answered (value or `null`) | type | this one (§7) |
| 4 | Type | the type's resolved value isn't unknown | nothing: the result is unknown (`undefined`) | 2 |

```
resolve(object, property):
  for layer in layers(object):          // branch? → own → origin? → type?
    state = layer.state(property)
    if state is VALUE:      return value
    if state is KNOWN_NULL: return null
    // UNKNOWN: try the next layer
  return undefined
```

Rules shared by every layer:
- **L1. A known null stops the lookup.**
- **L2. Writes go to the top layer only.**
- **L3. Lower layers are never copied up**, so lower-layer changes keep showing through (§2).
- **L4. The number of layers is known before a query runs.** Type chains have any depth, but they are resolved through objects in memory (document 2). A branch's layers (the branch and its ancestors) are loaded with the query (document 3, §5.1).
- **L5. Merged maps** (`mergesTypeValue`) combine key by key, with the upper layer's keys winning and `null` keys removing a key inherited from below. A whole-property known null still stops the lookup (L1).

---

## 4. How the three states are stored

| Storage layout | Unknown | Known null | Value | Mechanism |
| --- | --- | --- | --- | --- |
| **One table per class** (today) | `NULL`, not marked | `NULL`, marked | non-`NULL` | **the marker column (§5)** |
| One table per property *(experimental, document 3)* | no row | a row holding `NULL` | a row with a value | built in: needs no marker |

---

## 5. The marker column

### 5.1 Decision

Every table gets one `jsonb` column whose **keys** are the properties known to be null on that row:

```sql
"knownNullProperties" jsonb   -- NULL when the row has no known nulls; e.g. {"notes": true, "location": true}
```

- **Values are always `true`** and readers ignore them. They are reserved for later metadata (for example, when or by which operation a known null was learned) without a schema change.
- It is the **only** mechanism for whole-property known nulls. Alternatives are compared in §8.

### 5.2 Row states and invariants

| Column `p` | `p` is a key in the marker | State |
| --- | --- | --- |
| non-`NULL` | no | value |
| `NULL` | yes | known null |
| `NULL` | no | unknown |
| non-`NULL` | yes | **invalid** (I1) |

- **I1.** If `p` is a key, column `p` (when it exists) is `NULL`.
- **I2.** Only property names defined on the row's object descriptor (`objectDescriptorId`) are keys.
- **I3.** An empty object is stored as `NULL`, not `'{}'`. (Duplicates can't happen: object keys are unique.)
- **I4.** Only whole properties are keys. Keys removed inside a merged map are stored as JSON `null` inside the map value.

mod enforces these when writing. A `CHECK` constraint generated per column can verify I1 in development and test environments:

```sql
ALTER TABLE "Event" ADD CONSTRAINT "Event_knownNull_notes"
  CHECK (NOT coalesce("knownNullProperties" ? 'notes', false) OR "notes" IS NULL);
```

### 5.3 Converting between JavaScript and PostgreSQL

**Writing**

| JS value written | Column `p` | Marker |
| --- | --- | --- |
| a value | the value | remove key `p` |
| `null` | `NULL` | add key `p` |
| `undefined` (no own value, like `delete`) | `NULL` | remove key `p` |

```sql
-- p = null      (adding a key that's already there is harmless)
UPDATE "Event"
SET    "p" = NULL,
       "knownNullProperties" = coalesce("knownNullProperties", '{}'::jsonb) || '{"p": true}'
WHERE  id = $1;

-- p = value, or p = undefined
UPDATE "Event"
SET    "p" = $2,                                                   -- NULL for undefined
       "knownNullProperties" = nullif("knownNullProperties" - 'p', '{}'::jsonb)
WHERE  id = $1;

-- several properties at once
--   add:    || jsonb_build_object('p', true, 'q', true)
--   remove: - ARRAY['p', 'q']
```

**Reading**

| In the raw data | JS value |
| --- | --- |
| `p` present, non-`NULL` | the value |
| `p` present, `NULL`, key `p` in the marker | `null`, and `p` counts as fetched: no fetch, no lookup |
| `p` present, `NULL`, no key `p` | `undefined`: unknown |
| `p` absent (not part of the read) | `undefined`: unknown, and **must not overwrite** a value already known in memory |

- In JavaScript, the driver returns the marker as a plain object, so testing a property is `Object.hasOwn(marker, p)`.
- `RawDataService.recordSnapshot` already merges only the keys present in a record into an existing snapshot, which matches the last row.

**Partial reads.** Every `SELECT` mod generates includes `"knownNullProperties"`, whatever the read's expressions are (it goes in each mapping's `requisitePropertyNames`). The same applies to included rows (document 1.2, R4).

### 5.4 Properties without a column

The marker stores **names**, so it can also record knowledge about properties that have no column on the row. One example is a to-many relationship stored as foreign keys on related rows (`organization.memberships`). The key `memberships` means "known to have none", so an empty inverse query is a known empty set, not a cache miss.

- To-many relationships stored as arrays: `'{}'` is already a known empty value and needs no marker.
- Within one read, receiving the response for a to-many read expression makes that relationship complete for every matching object (document 1.2, §8).

---

## 6. Querying principles

1. **Test whether a layer knows the property, not whether its value is `NULL`.** `COALESCE(upper, lower)` is correct only where `NULL` can only mean unknown. On a marked column, `COALESCE` gets known nulls wrong. Use:
   ```sql
   CASE WHEN upper.col IS NOT NULL OR upper."knownNullProperties" ? 'col'
        THEN upper.col ELSE lower.col END
   ```
   Branch rows are sparse, so the same test applies per property in each branch layer. Whether a row exists decides only whether the object exists (document 3, §5.2).
2. **Split filters on fall-through values so each part can use an index:** rows whose own value matches, plus rows where the property is unknown and the lower layer matches. Document 2 applies this to types.
3. **Translating criteria.** FRB's `==` is `Object.equals` (`core/frb/operators.js`), and `Object.equals(null, undefined)` is `false`. FRB also has `defined()` (`value != null`), and `operators.js` defines `isUndefined` and `isNotUndefined`:

| FRB | True when | SQL on one layer |
| --- | --- | --- |
| `p == null` | **known null** only | `coalesce("knownNullProperties" ? 'p', false)` |
| `p != null` | value or unknown | `NOT coalesce("knownNullProperties" ? 'p', false)` |
| `p.defined()` | value | `p IS NOT NULL` |
| `!p.defined()` | known null or unknown | `p IS NULL` |
| `isUndefined` on `p` | unknown | `p IS NULL AND NOT coalesce("knownNullProperties" ? 'p', false)` |
| `isNotUndefined` on `p` | value or known null | `p IS NOT NULL OR coalesce("knownNullProperties" ? 'p', false)` |

   This also matches evaluation in memory: an unfetched property reads as `undefined`, so `p == null` is false for it in JavaScript and in SQL alike.
4. **Operators and indexes.** `?` (has key), `?|` (has any of the keys) and `?&` (has all of them) can use a GIN index with the default `jsonb_ops` (`CREATE INDEX … USING gin ("knownNullProperties")`). Add the index only if "is known null" queries become common. If a tool or driver treats `?` as a placeholder (node-postgres doesn't), use `"knownNullProperties" @> '{"p": true}'`, which is also indexable.

---

## 7. The origin layer (caching data from other origins)

| Local state of `p` | Action |
| --- | --- |
| value | return it, no origin call |
| known null | return `null`, **no origin call** |
| unknown, comes from an origin | call the origin once; store the value or a known null (§5.3) |

- **Updates from an origin** write each property they include. Properties they don't include are left alone.
- **To force a property to be fetched again**, set its column to `NULL` and remove its key from the marker.
- **Known nulls are cache entries** and expire under the same rules as cached values (D4). If expiry ever needs to be specific to known nulls, the marker's values (§5.1) can hold when each one was learned.
- **Backfill (optional):** the properties an origin reported as null can be computed from `DataObject.originDataSnapshot`.

> **D1.** By default, an origin's `null` becomes a known null, which stops the type layer (L1). If a mapping wants an origin's `null` to fall back to the type, it must declare that explicitly.

---

## 8. Alternatives considered

### 8.1 The marker's type: `jsonb`, `text[]` or `hstore`

| | `jsonb` object (chosen) | `text[]` | `hstore` |
| --- | --- | --- | --- |
| Key test | `?`: binary search over sorted keys, directly on the stored value | `@>` / `= ANY`: unpacks the array, then scans it | `?` |
| Rows with no known nulls (most rows) | `NULL`: one bit | same | same |
| Size with one key (approx.) | ~20 bytes | ~35 bytes | ~20 bytes |
| Add or remove | `||` and `-`; adding a key twice is harmless | `array_append` + a duplicate check, `array_remove` | `||` and `-` |
| GIN index | yes (`jsonb_ops`) | yes (`array_ops`) | yes |
| Value of a key | any JSON: room for metadata later | none | text only |
| In JavaScript | an object: `Object.hasOwn` | an array: `includes` | needs a parser |
| Dependency | built in | built in | requires the `hstore` extension |

**Speed:** markers hold zero to a few keys, so the key test costs microseconds with either type, far less than reading the row. `jsonb` avoids unpacking an array on each test, which shows up only in CPU-bound scans of millions of rows. `jsonb` was chosen because it is **simpler** (set semantics, no duplicate check, an object in JavaScript), slightly smaller, and leaves room for metadata. `hstore` offers nothing more and adds an extension.

### 8.2 Other approaches

| Alternative | Why it was rejected |
| --- | --- |
| A reserved "nothing" value per type (nil UUID, `''`, `NaN`, …) | `boolean`, integer types, `interval` and enums have no spare value. Reserved values collide in unique indexes and distort aggregates. |
| A companion boolean column per property | Doubles the columns, and every schema change needs a matching one. |
| A bitmask of column positions | Breaks when columns change. |
| Storing everything as JSONB | Loses native types, indexing and range operators. |

---

## 9. Migration and schema changes

- **Adding the marker** is a fast, metadata-only change, with no backfill: `ALTER TABLE "Event" ADD COLUMN "knownNullProperties" jsonb;`. Existing `NULL`s read as unknown, which is how they behave today.
- **Renaming a property** renames its key:
  ```sql
  UPDATE "Event"
  SET    "knownNullProperties" = ("knownNullProperties" - 'old') || jsonb_build_object('new', "knownNullProperties" -> 'old')
  WHERE  "knownNullProperties" ? 'old';
  ```
- **Removing a property** removes its key (`- 'p'`, then `'{}'` → `NULL`).
- **Every table** gets the marker, for uniformity.

---

## 10. Testing

1. **Round trip:** `null` comes back as `null`; `undefined` as `undefined`; a value as the value.
2. **Every layer combination:** for each layer, each of the three states, with L1 checked at every position.
3. **Merged maps:** key override, inherited keys, `null` key removal, whole-property known null.
4. **Partial reads:** properties a read didn't fetch stay unknown and don't overwrite values in memory.
5. **Origin cache:** a property the origin reported as null causes exactly one origin call.
6. **Criteria parity:** each FRB form in §6.3 gives the same objects in memory as in SQL, across all three states.
7. **Invariants I1–I4** after every kind of write, including adding the same key twice and removing the last key.

---

## 11. Open decisions

| # | Decision | Default proposed |
| --- | --- | --- |
| D1 | Does an origin's `null` stop the type layer? | Yes, unless a mapping declares otherwise |
| D4 | Separate expiry for known nulls | No; same rules as cached values |

Resolved: **D2** (§6.3).
