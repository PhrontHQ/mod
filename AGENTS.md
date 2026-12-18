# AGENTS.md — mod

Conventions for anyone (person or coding agent) writing code, descriptors or seeds in **mod** and in the packages built on it (business.mod, manufacturing.mod, ford.mod, plum…). Dependent packages point here; package-specific additions live in their own `AGENTS.md`.

`CLAUDE.md` should contain a single line: `See AGENTS.md.`

---

## 1. Performance and allocation

Getters on model objects are called often, from bindings, validation rules and criteria evaluation. Avoid allocations that serve no purpose.

- **Don't allocate an array just to seed a collection.** Write `const seen = new Set(); seen.add(x);`, not `new Set([x])`. Same for `Map`.
- **Seed a Set from an existing array directly** when you need both deduplication and the result: `const seen = new Set(this.siblingPillars); … seen.add(p); … return Array.from(seen);` rather than maintaining a parallel array and Set.
- **Don't copy an array that was just created**, e.g. `.filter(...).slice()`.
- **Don't write `x || []` in hot getters.** Return a shared frozen empty array (`const EMPTY = Object.freeze([])`) or handle `undefined`.
- **Use a Set for membership checks inside loops**, not `Array.prototype.includes`.
- **Build strings with template literals**, never `+` chains. (Rationale: consistency and readability; engines may compile both similarly.)
- Prefer `for…of` / indexed loops over chains of `map`/`filter`/`concat` in getters that run per object.

Mechanical rules are enforced by ESLint (see §6); the rest is review.

## 2. Naming

- **Method arguments**: article + type name — `anIssueType`, `anOrganization`, `aPillar`, `anotherType`. Local variables follow the same style when they hold a single model object.
- **Use the model's own words.** Don't introduce synonyms: a prototype used as a type is a *type* (`isType: true`), never a "kind".
- **Type chain**: `ownX` is the stored property; `x` is the value merged or looked up along `type`. Single values: a getter returning `this._x` if set, else the type's `x` — same property name, no `effective…` prefix.
- **"effective…"** is not used for type-chain lookups.
- **Properties pointing to a type** end in `Type` (`quantityType`, `baseQuantityType`, `derivedQuantityType`).
- **Time ranges** end in `TimeRange` (`existenceTimeRange`, `measuredTimeRange`, `scheduledTimeRange`).
- **Booleans** start with `is` / `has` and describe the subject: `isType`, `isDifference`, `isIntegerQuantity`.
- **Name properties after what they hold, ending with the value's type** where it helps: `performanceToStringConverter`, `originatingOrganization`.

## 3. Model

- **Prototypes are data.** Types are instances of the same class with `isType: true`, linked by `type`. Prototypes don't fill required operational properties; validation rules skip `isType`.
- **Values not set on an instance are read from its type chain.** `undefined` means "not set, look it up"; `null` is a real value.
- **Derived properties** set `isDerived: true` on their descriptor, and a `definition` (FRB expression) whenever FRB can express it. If the implementation is in code, `isDerived: true` is still required.
- **Structural link or role?** If the link is part of what the object is and doesn't change during its life (e.g. `governedOrganizations`, `parent`), make it a structural property. If it changes over time, its history matters, or its kinds vary by type (owner, delegate, assignee, reviewer), use roles: `AssignableRole` + `RoleAssignment`. Read often but historized → store assignments and expose a derived current value (`Issue.assignee`).
- **Assignments are ended, not deleted** (`existenceTimeRange`).
- **Classes are for what an object *is*.** If an object could stop being an X without changing (part, product, customer), X is a relationship or role, not a class.
- **Tangibility is a property (`isTangible`), not a class.**
- **Cardinality**: use `cardinalityRange` (minimum > 0 means mandatory). Don't use `mandatory` / `isMandatory`.
- **Validation rules** are `ExpressionValidationRule`s declared in the `.mjson`, with a criteria. Heavy logic goes in a derived getter the criteria reads. Each criteria also reads the stored property it is about (e.g. `!formula || formulaSyntaxError == null`) so failures attach to that property. Severity is set on the rule.
- **Quantities**: values are `Quantity` instances whose `type` is a quantity type; conversion factors are exact strings (decimal or ratio), parsed by `Rational`; round once. `canonicalValue` is computed by the worker, never taken from the client.
- **Inverses**: declare an inverse only when it's navigated and bounded. Lower packages (mod) never declare inverses pointing into higher ones (business.mod…).

## 4. Seeds (`data/instance/**/main.mjson`)

- **One kind of object per file**; small embedded entries (e.g. base exponents) stay with their owner.
- **`root.value` is a map keyed by readable identifier**, so other files can reference `@label.identifier`.
- Every seeded object has a readable `identifier` and a **UUIDv7 `uniqueId`** generated with `mod/core/uuid.js` (`generate(date, true)`). Never regenerate a released uniqueId.
- Reference other files with `{"object": "package/data/instance/…/main.mjson"}` (path from package root) and values with `{"=": "@label.identifier"}`.
- Avoid reference loops between files; if two files must refer to each other, one side should be filled by inverse.

## 5. Files and modules

- Each class has a `.js` and a `.mjson` with the same base name. Every property descriptor has a `description` written for someone with no context.
- mod's module paths inside mod are package-relative (`core/core`, `data/model/…`); other packages use `mod/…`.
- When renaming a module, leave a forwarding module at the old path, marked deprecated, until callers are migrated.
- Specs go in `test/spec/…` and are registered in `test/all.js`; they must pass both in `run.html` and `run-node.js`. Specs that depend on locale set it explicitly and build expected strings with `Intl`.

## 6. Lint (enforced)

Add to the ESLint config:

```js
rules: {
    "prefer-template": "error",
    "no-restricted-syntax": ["error",
        { selector: "NewExpression[callee.name='Set'] > ArrayExpression", message: "Use new Set() then .add(), or new Set(existingArray)." },
        { selector: "NewExpression[callee.name='Map'] > ArrayExpression", message: "Use new Map() then .set()." }
    ]
}
```

Agents should run the linter before declaring work done.
