# Control Centers, Pillars and KPIs: Governing Structures on Prototype-Typed Organizations

Status: proposal 5, draft for internal review

Modeling target: `business.mod` (shared), `manufacturing.mod` (domain)

**Changes since proposal 4.1:**
1. **One role mechanism for organizations and relationships.** `RelationshipRole` (a role defined on a party, with a cardinality range, ranking and rules) and `RelationshipRoleAssignment` (a party holding that role with a party, for a period) replace `OrganizationRole` and `OrganizationRoleAssignment`. They also replace the hard-coded ends of party–party relationships: `customer`, `supplier`, `responsibleParty` (§ Roles and membership).
2. **Assignments aren't parties.** In proposal 4, `OrganizationRoleAssignment` extended `PartyPartyRelationship`, so every assignment was a `Party`. A `RelationshipRoleAssignment` is a plain `DataObject`.
3. **Relationships stay parties, deliberately** (P1 withdrawn). They have communication channels of their own, and can hold roles in other relationships (§ Party–party relationships).
4. **No generic `firstParty` / `secondParty` ends** (P2 superseded). A relationship has any number of participants, each one an assignment.
5. **The responsible parties of a B2C relationship are assignments in that relationship** (role *Financially responsible*, ranked). They replace `B2CCustomerSupplierResponsibleParty` (P5).
6. **Readable names stay, as derived properties** (`customer`, `supplier`), defined as expressions over the assignments. They store nothing.
7. **Employment positions and staffing are mapped onto the same pair**, to be implemented later (§ Employment positions and staffing).
8. **Branches:** one in-memory instance per branch; a branch reads through to its parent branch, live (§ Pattern, Branches). To be carried into document 3.
9. **Quantity types follow document 2's type rules**, restated (§ Quantities).
10. **Subclasses for structure are made explicit:** a subclass is justified by behavior or by properties of its own, never by a role or a level (§ Two mechanisms).

Earlier changes: proposal 4.1 renamed "kind" to *type* and `Kpi` to `PerformanceIndicator`. Proposal 4 moved KPIs to organizations, added measured values and the quantity algebra, and aligned with data-layer documents 1–3.

Unchanged sections are carried over from proposal 4.1 as they were.

---
## Purpose

Model the factory governance hierarchy (Team → Zone → Department → Plant → Business control centers), its pillars and KPIs, as data on plain instances, using a typed-instance pattern with prototype-chain defaulting.

- **The design generalizes to any governance structure of an organization.** A board of directors is the same construct.
- **One role mechanism for organizations and relationships alike:** roles defined on a party (an organization, a relationship, or their prototypes), and the parties holding them, for a period. The Pillar Owner, a B2C customer, and the parents responsible for paying all use it.
- **KPIs attach to organizations of every type.**
- **The quantitative layer** (`Quantity`/`Unit`) aligns with VIM / ISO 80000 and adds dimensional algebra as data.

## Two mechanisms govern what belongs where

1. **Behavior or structure → classes.** Genuinely behavioral variation (type-specific operations, divergent invariants, distinct lifecycle) earns a subclass: `Workstation` is the sole current case. **Structure does too** *(made explicit in proposal 5)*: properties that only some instances have, e.g. `Pillar` extending `Organization`, or an assignment subclass adding `orders`. A subclass never encodes a role or a level. Those are data.
2. **Levels, roles, defaults, quantity types, compositions → seeded prototype instances.** Physical and governance levels, role×organization pairings, quantity types, display formats, and success criteria are data on prototype instances.

---

## Pattern: type = prototype instance of the same class

Every object with variants points, via `type`, at a **prototype instance of its own class** (organization → organization, governing structure → governing structure, relationship role → relationship role, pillar → pillar, quantity → quantity, unit → unit, KPI → KPI). Properties not held on an instance are looked up through its type chain — the same delegation idea as JavaScript's prototype chain:

- `type` is `__proto__`: instance → prototype, one hop at a time, recursively.
- Prototypes are linked to their instances through a `typeInstances` collection.
- Assignments on real instances **shadow** the prototype's default values.

### Resolution rules

1. **Prototypes are abstract (decision: flavor "a").** Type instances carry no operational data. Inheritance runs instance → type only; the `type` link never traverses downward into an object. (Exception by design: a *derived quantity type* carries no `value` but *does* carry structural data (`composition`) — structure is not operational data.)
2. **`typeInstances` fields a middle lifecycle state (`nonOperational`)** in addition to real (user-facing/operational) states, so code can distinguish abstract seeds from commercial instances.
3. **Inheritance must not bind implementations to private fields.** Property descriptors are published; defaults resolve starting at the instance, then the type chain.
4. **Effective properties compose with the org parent chain.** Operational/provisioning properties (identity providers, applications) live on real orgs — typically a company-level ancestor. A derived property such as `effectiveIdentityProviders` walks `parent` up until a value is set. Leaf orgs inherit provisioning **transitively through the parent chain**, not through `type`.
5. **Multi-hop lookup is the point, not an edge case.** Defaults and rules resolve recursively along the type chain (Team CC → Control Center → …), never one link. `typeInstances` as a query must likewise answer the chain below a prototype, not just direct links.
6. **Separate "unset" from "set to nothing."** Absence means "go ask the type"; deliberately overriding to empty needs explicit semantics (null-to-override or a flag) — the `hasOwnProperty` distinction.
7. **Writes never travel down the chain.** Editing a prototype default is a one-object edit; every instance reading through it sees the new value. Prototypes are widely shared, so changes ripple silently across populations — diagnostic tooling must be able to answer "which instances read this value through me."
8. **Escape hatch for performance:** values may later be denormalized (copied down the chain) and invalidated on prototype change. No need now; cheap later.

### How the rules are implemented (data-layer documents 1–3)

| Rule | Implemented by |
| --- | --- |
| 1, 2 | Document 2, T2 (only prototypes can be types) and T4 (no dangling types) |
| 3, 7 | Document 2, §5: resolution walks published properties of in-memory objects; bindings on inheriting instances are notified when a prototype changes |
| 5 | Document 2, §3: every read includes `traverse{type}`, so whole chains arrive in one round trip; `typeInstances` (T5) answers below a prototype |
| 6 | Document 1: three states per property (value, known null, unknown); the `knownNullProperties` marker in PostgreSQL |
| 8 | Document 2, §9: the pre-resolved prototype table, deferred |
| "which instances read this value through me" | `typeInstances` recursively, filtered on instances that don't own the property |

Prototype defaults can also be prepared in a **branch** and merged after review (document 3), e.g. next year's KPI targets.

### Branches *(new: to carry into document 3, §5.6)*

- **One in-memory instance per branch.** The same object (same id) has one instance per branch in play, and uniquing is per branch. Two sections of an application working on two branches each have their own instance, so a getter never has to guess which branch it's read for.
- **In the database**, a branch's row of an object has its own primary key.
- **Raw-data snapshots are kept per branch.** A branch's snapshot uses its parent branch's snapshot as its JavaScript prototype, so lookups fall through naturally at the raw-data level, client-side.
- **Reads through to the parent are live.** A branch sees the parent's later changes to anything it hasn't changed itself, so it stays current with no step to bring it up to date. A merge conflict arises only when both changed the same property after the branch was created, which the operation log detects.
- **Server-side reads must match:** a branch's row first, then its parent's, also live.
- **Open (B1):** the parent deleting an object the branch still uses, e.g. an assignment's assignee.

### Recurring join idiom

Four uses of the same shape — "X-in-Y-with-conditions":
- `OrganizationDeviceAllocation` — device at an organization, with role/conditions
- `RelationshipRole` *(replaces `OrganizationRole`)* — role defined on a party, with cardinality range, ranking, rules
- `RelationshipRoleAssignment` *(replaces `OrganizationRoleAssignment`)* — party holding a role with a party, for a period
- `OrganizationKeyPerformanceIndicator` *(replaces `PillarKpiAssociation`)* — KPI in an organization's list, with order and visibility

The pattern: when attributes of a *membership* (not of either endpoint) are needed, they belong on a join object, not on the member.

---

## Work divisions (physical structure)

`FactoryWorkDivision` extends `Organization`. The physical hierarchy only; no governance semantics.

```
Workstation -> Station -> Area -> Department -> BulkArea -> Section -> Plant -> Division -> Factory -> CustomsZone -> Business
```

Physical containment is expressed with parent/suborganizations relationships; levels are type-instance prototypes for descriptor lookup. Subclasses must not capture leaf variation — Team, Zone, etc. are type instances, **not** subclasses.

`Workstation` is retained as the sole **behavioral** subclass (sensor/device-bearing responsibilities that survive as operations):

```jsonc
// workstation.mjson
{
    "root": {
        "name": "Workstation",
        "description": "Behavioral subclass of FactoryWorkDivision; other division levels are expressed as type instances.",
        "extends": "business.mod/data/model/organization/organization.mjson",
        "propertyDescriptors": [
            {"@": "station", "short": "S", "type": "ref", "target": "factory-work-division.mjson", "cardinality": 1}
        ],
        "prototypeInstances": [
            {
                "name": "Workstation",
                "description": "Workstation prototype instance — every real station points at this via `type`.",
                "embedded": [{"@": "station"}]
            }
        ]
    }
}
```

**`WorkstationType` elimination:** every sensor-bearing requirement reduces to the workstation behavioral-control mechanism; every non-behavioral attribute reduces to property values on real instances.

**Migration:** where a workstation currently has a `WorkstationType`, create a sibling real work-division instance from that type's property set and re-embed, then the workstation gains the same properties through its behavior. (Alternative: export all instances, import templates, rename instances from their type — *undecided*, pending confirmation of who/what consumes the type references.)

---

## Governing structures (governance body per org node)

A **governing structure** is an organization (a group of people — a leadership circle, a board) associated with exactly one organization node, holding governance roles with authority scopes.

*Semantic check:* a board of directors fits this class exactly — Chair (1..1), Corporate Secretary (1..1), Directors (N) — via the same machinery, which is the evidence the abstraction is real rather than invented.

**Role placement (revised):** Owner and Delegates belong to the **Pillar**, not the control center. The control center is believed to still have an **Admin** (to be validated).

### Class placement

Lives in `business.mod` (organization-level, org-generic), not `manufacturing.mod`.

```jsonc
// organization-governing-structure.mjson
{
    "root": {
        "name": "OrganizationGoverningStructure",
        "description": "A governance structure of an organization: a body of people, in roles with authority scopes, that governs one organization node.",
        "extends": "business.mod/data/model/organization/organization.mjson",
        "propertyDescriptors": [
            {"@": "governedOrganization", "cardinality": "1", "type": "ref", "target": "organization.mjson", "inverse": "governingStructure"}
        ]
    }
}
```

On `Organization`:

```jsonc
{"@": "governingStructure", "cardinality": "0..1", "type": "ref", "target": "organization-governing-structure.mjson", "inverse": "governedOrganization"}
```

| Property | On | Cardinality | Reads as |
| --- | --- | --- | --- |
| `governingStructure` | `Organization` | 0..1 | an org node may have a governing structure (ungoverned nodes allowed) |
| `governedOrganization` | `OrganizationGoverningStructure` | 1 | a governance structure must govern exactly one org node |

### Type ladder

| Prototype instance | Level | Where it lives |
| --- | --- | --- |
| Board of Directors | (company) | business.mod seeds |
| Control Center | (governance type) | manufacturing.mod seeds |
| Business / Plant / Zone / Team Control Center | (governance level) | manufacturing.mod seeds |

Type chain resolves "type of governance" and "level" via rule 5 (multi-hop): `TeamCC.type → "Team Control Center"`, whose `.type → "Control Center"`.

The CC hierarchy (Team CC → Zone CC → …) is its own parent/child tree of leadership circles, parallel to — but distinct from — the physical work-division tree. The two trees are welded by `governingStructure`/`governedOrganization`. Branch-coherence rule: a CC's `parent` CC must govern an ancestor of its `governedOrganization`'s node.

---

## Roles and membership *(rewritten in proposal 5)*

Proposal 4 had two mechanisms for "a party in a role":
- **For organizations:** `OrganizationRole` (the slot) and `OrganizationRoleAssignment`.
- **For relationships:** hard-coded ends (`customer`, `supplier`, `responsibleParty`).

Proposal 5 replaces both with one pair:

| Proposal 4 | Proposal 5 |
| --- | --- |
| `OrganizationRole` | `RelationshipRole`, with `party` instead of `organization` |
| `OrganizationRoleAssignment` (a `PartyPartyRelationship`, so a `Party`) | `RelationshipRoleAssignment` (a plain `DataObject`) |
| `customer` / `supplier` columns on `CustomerSupplierRelationship` | assignments with roles *Customer* and *Supplier* |
| `B2CCustomerSupplierResponsibleParty` | assignments with role *Financially responsible*, ranked |
| `assignedParties` (derived) | `assigneesByRole` (derived) |

**Why one pair works for both:** making Pat a delegate of the Safety Pillar creates a relationship between Pat and the pillar. Emma being the customer in her orthodontic treatment is the same thing: a party holding a role with another party, for a period.

### Three concepts, each stated once

| Concept | Says | Example |
| --- | --- | --- |
| `Role` (seeded, unchanged) | **what** the role is | *Customer*, *Supplier*, *Financially responsible*, *Owner*, *Delegate*, *Admin* |
| `RelationshipRole` | **where** it can be held, **how many**, whether **ranked**, under which **rules** | *Customer* on "B2C customer–supplier relationship", exactly 1 |
| `RelationshipRoleAssignment` | **who** holds it, **with whom**, **when**, at which **rank** | Emma is *Customer* in R1, from 2026-09-01 |

Roles are referenced by their stable `identifier` (`customer`, `supplier`, `financiallyResponsible`, …), never by name.

### `RelationshipRole`: a role defined on a party

```jsonc
// relationship-role.mjson
{
    "root": {
        "name": "RelationshipRole",
        "description": "A role that parties can hold with a party, defined on a prototype (for all its instances) or on one instance. Holds how many parties may hold it at once, whether they are ranked, and the rules governing it.",
        "propertyDescriptors": [
            {"@": "party", "cardinality": "1", "type": "ref", "target": "mod/data/model/party/party.mjson", "inverse": "relationshipRoles",
             "description": "the party the role is defined on: a prototype (Pillar, B2C customer–supplier relationship) or one instance"},
            {"@": "role", "cardinality": "1", "type": "ref", "target": "mod/data/model/party/role.mjson"},
            {"@": "type", "cardinality": "0..1", "type": "ref", "target": "relationship-role.mjson", "inverse": "typeInstances",
             "description": "a role defined on an instance can inherit from a prototype's role"},
            {"@": "participantCardinalityRange", "cardinality": "0..1", "type": "ref", "target": "range.mjson",
             "description": "min/max number of assignments overlapping at any instant, like cardinalityRange on property descriptors; unset = 0 to unbounded"},
            {"@": "isRanked", "cardinality": "0..1", "type": "boolean",
             "description": "assignments must carry a ranking, unique among overlapping assignments"},
            {"@": "assignmentDescriptor", "cardinality": "0..1", "type": "ref", "target": "object-descriptor",
             "description": "the RelationshipRoleAssignment subclass assignments must be (e.g. ResponsiblePartyAssignment); unset = any"},
            {"@": "assigneeDescriptors", "cardinality": "-1", "type": "ref", "target": "object-descriptor",
             "description": "classes allowed as assignees (e.g. Person for a B2C Customer), subclasses included; unset = any Party"},
            {"@": "rules", "cardinality": "-1", "type": "ref", "target": "rule.mjson",
             "description": "rules governing the role, e.g. what its holders may do (access control)"},
            {"@": "assignments", "cardinality": "-1", "type": "ref", "target": "relationship-role-assignment.mjson", "inverse": "relationshipRole"}
        ]
    }
}
```

- **Roles are usually defined on prototypes:** "Pillar Owner" on the Pillar prototype, *Customer* on the "B2C customer–supplier relationship" prototype. Every instance inherits them through its type chain.
- **An instance can define its own role**, e.g. a Safety Champion only the Safety Pillar has, or R1 requiring at least one financially responsible party. If it defines a role that's already defined higher up, its own wins: effective roles are merged along the type chain, keyed by `role`.
- **No per-instance copies.** Proposal 4 gave each real pillar its own `OrganizationRole` instances. In proposal 5, roles stay on the prototype, and the assignment's `party` says which pillar.
- `object-descriptor` stands for mod's `ObjectDescriptor` (path illustrative).

### `RelationshipRoleAssignment`: a party holding a role with a party

```jsonc
// relationship-role-assignment.mjson
{
    "root": {
        "name": "RelationshipRoleAssignment",
        "description": "A party (the assignee) holding a relationship role with a party, for a period: e.g. Pat is Delegate of the Safety Pillar; Emma is Customer in R1.",
        "propertyDescriptors": [
            {"@": "party", "cardinality": "1", "type": "ref", "target": "mod/data/model/party/party.mjson", "inverse": "roleHolders",
             "description": "the instance the role is held with (the Safety Pillar, R1); must be the role's party, or have it in its type chain"},
            {"@": "relationshipRole", "cardinality": "1", "type": "ref", "target": "relationship-role.mjson", "inverse": "assignments"},
            {"@": "assignee", "cardinality": "1", "type": "ref", "target": "mod/data/model/party/party.mjson", "inverse": "heldRoles",
             "description": "who holds the role: a person, an organization, or a relationship (e.g. a family group)"},
            {"@": "ranking", "cardinality": "0..1", "type": "number",
             "description": "precedence among the assignees of the same role with the same party: 1 is asked first; required when the role isRanked"},
            {"@": "role", "cardinality": "1", "type": "ref", "target": "mod/data/model/party/role.mjson",
             "definition": "relationshipRole.role", "description": "derived, for readability and queries"}
        ]
    }
}
```

- **`existenceTimeRange` is inherited from `DataObject`:** when the assignment holds, open-ended for current ones. Assignments are ended, not deleted, so history is kept. Who changed them and when comes from the operation log (document 3, §7).
- **Not a `Party`.** The assignment row *is* the relationship between the assignee and the party. A separate relationship `Party` exists only when the relationship as a whole has a life of its own (§ One shape per type).
- **Subclasses add properties; they never encode a role.** The role stays data, in `relationshipRole`. A role restricts which subclass its assignments must be, through `assignmentDescriptor`. Examples:
  - `ResponsiblePartyAssignment`: reminder preferences, e.g. `customerWantsSMSReminders`, `customerWantsEmailReminders`.
  - `RelationshipSupplierAssignment`: `orders` (§ Party–party relationships).
- **Ranking means precedence**, e.g. who pays first. Personal display order (how one user prefers to see a list) is a user preference, and out of scope.

### On `Party`

| Property | Contents | Example |
| --- | --- | --- |
| `relationshipRoles` | Roles defined on me | "Pillar" prototype → Owner, Delegate |
| `effectiveRelationshipRoles` | My roles plus those of my type chain, merged by `role` | Safety Pillar → Owner, Delegate (from "Pillar") |
| `roleHolders` | Assignments whose `party` is me: who holds roles with me | Safety Pillar → Sam (Owner), Pat (Delegate) |
| `heldRoles` | Assignments where I'm the `assignee`: roles I hold | Pat → Delegate of the Safety Pillar |
| `roleHoldersByRole` | Derived `Map<Role, RelationshipRoleAssignment[]>` of my current role holders, sorted by `ranking`; gives access to each assignment's own properties | R1 → *Financially responsible* → [Dad's, Mom's, Grandma's assignments] |
| `assigneesByRole` | Derived `Map<Role, Party[]>` | R1 → *Financially responsible* → [Dad, Mom, Grandma] |

- **"Current"** means the assignment's `existenceTimeRange` contains now. The full history is in `roleHolders`.
- **The map keys are `Role` objects**, not `RelationshipRole`s. Generic code asks "who is Customer?", whichever prototype defined that role. Role objects keep their identity within a branch.
- **Renamed during the discussion:** `participantsByRole` → `roleHoldersByRole`, `partiesByRole` → `assigneesByRole`, to match the class names.

### Readable names: derived properties

Domain classes and prototypes keep readable names, defined as expressions over the assignments:

```
customer = roleHoldersByRole.get(@Role.Customer).one().assignee
supplier = roleHoldersByRole.get(@Role.Supplier).one().assignee
```

- **They store nothing.** No role identifier becomes a column or part of the schema. The expression is the only place that refers to *Customer*, by its stable identifier, just as code refers to a seeded unit.
- **Reading** `R1.customer` returns Emma. If Emma's assignment is ended and another starts, `R1.customer` follows.
- **Writing** `R1.customer = someone` must create the assignment, or end the current one and create another. That's done either by FRB (if the expression can be reversed) or by a setter, decided during implementation (R3).
- **A new Converter in the mapping** translates these properties into SQL (a join on the assignment whose role matches) and handles writing.
- **Optional:** generic code never needs them.

### One shape per type

An assignment always links an assignee to a party. Whether a relationship `Party` sits in between is **decided by the type, once**, by where its prototype defines the roles:

| Type | Roles defined on | Shape, for every instance |
| --- | --- | --- |
| Pillar | the "Pillar" prototype (an organization) | **direct:** `party` = the pillar, `assignee` = Pat |
| B2C customer–supplier relationship | the relationship prototype | **through a relationship `Party`:** `party` = R1; Emma, Bright Smiles, Dad… are each an assignee |

Individual instances never choose between the two. Otherwise "my suppliers" would need two queries, and the two shapes could disagree.

### Validation

| # | Rule | Checked |
| --- | --- | --- |
| V1 | An assignment's `party` is its role's `party`, or has it in its type chain | on write |
| V2 | **Closed by construction:** an assignment must point to a `RelationshipRole`, so a role no type defines can't be assigned | structural |
| V3 | **Maximum:** at no instant do more assignments overlap than the role's effective maximum | rejected on write; exclusion constraint when the maximum is 1 |
| V4 | **Minimum:** reported, not rejected, so handovers aren't blocked. A party below a role's minimum shows as incomplete. | reported |
| V5 | The assignee's class is in the role's `assigneeDescriptors`, if set | on write |
| V6 | The assignment's class is the role's `assignmentDescriptor` (or a subclass), if set | on write |
| V7 | Ranked roles: `ranking` is set, and unique among overlapping assignments of the same role with the same party | on write; exclusion constraint |
| V8 | Prototypes have no assignments (rule 1: no operational data) | on write |

```sql
-- V3, for roles whose maximum is 1 (e.g. Pillar Owner, Customer): requires btree_gist
ALTER TABLE "RelationshipRoleAssignment" ADD CONSTRAINT "single_holder"
  EXCLUDE USING gist ("party" WITH =, "relationshipRole" WITH =, "existenceTimeRange" WITH &&)
  WHERE ("isSingleHolder");     -- set from the role's effective maximum when written

-- V7
ALTER TABLE "RelationshipRoleAssignment" ADD CONSTRAINT "unique_ranking"
  EXCLUDE USING gist ("party" WITH =, "relationshipRole" WITH =, "ranking" WITH =, "existenceTimeRange" WITH &&)
  WHERE ("ranking" IS NOT NULL);
```

**`party` must be part of the constraint:** one Owner role, defined on the Pillar prototype, is shared by every pillar. Without `party`, it would allow a single owner across all pillars.

**Delegates** are a role, as decided in proposal 3: "Pillar Delegate" (0..*), not a person-to-person relationship. A temporary stand-in for the owner is an ordinary assignment to "Pillar Owner" with a short range. If it overlaps the owner's own assignment, it's rejected by the maximum of 1 (V3), which makes the handover explicit.

### Example: the Safety Pillar

| `RelationshipRole` | `party` | `role` | `participantCardinalityRange` |
| --- | --- | --- | --- |
| PO | "Pillar" (prototype) | Owner | 1..1 |
| PD | "Pillar" (prototype) | Delegate | 0..* |

| `RelationshipRoleAssignment` | `party` | `relationshipRole` | `assignee` | `existenceTimeRange` |
| --- | --- | --- | --- | --- |
| a10 | Safety Pillar | PO | Lee | 2026-03-01 → 2026-06-30 |
| a11 | Safety Pillar | PO | Sam | 2026-07-01 → (open) |
| a12 | Safety Pillar | PD | Pat | 2026-01-15 → (open) |

The Safety Pillar's type chain includes "Pillar", so V1 holds. Lee and Sam don't overlap, so V3 holds.

### Queries and indexes

| Question | Answer |
| --- | --- |
| Every role party P holds, anywhere (organizations, relationships, later jobs) | `P.heldRoles`: one inverse, one index |
| Who holds roles with X | `X.roleHolders` |
| My suppliers | a self-join on assignments (below) |

```sql
CREATE INDEX ON "RelationshipRoleAssignment" ("assignee", "relationshipRole") INCLUDE ("party");
CREATE INDEX ON "RelationshipRoleAssignment" ("party", "relationshipRole") INCLUDE ("assignee");

-- "my suppliers". $customerRoleIds / $supplierRoleIds: the RelationshipRole ids whose role is
-- Customer / Supplier. Roles are defined on prototypes, so they're few: cacheable reference data.
SELECT s."assignee"
FROM   "RelationshipRoleAssignment" c
JOIN   "RelationshipRoleAssignment" s ON s."party" = c."party"
WHERE  c."assignee" = $me
  AND  c."relationshipRole" = ANY($customerRoleIds)
  AND  s."relationshipRole" = ANY($supplierRoleIds)
  AND  c."existenceTimeRange" @> now() AND s."existenceTimeRange" @> now();
```

A cover property such as `suppliers` on `Party` can be defined as the same expression, translated by the same Converter.

### Access control

Unchanged in principle from proposal 4. "May edit the KPIs of pillar X" becomes: an assignment of the current party whose `party` is X (or an organization whose role rules grant it, e.g. the CC Admin), whose range contains now, and whose role's `rules` grant the operation. The same applies to relationships, e.g. "may see R1's orders".

## Party–party relationships *(rewritten in proposal 5)*

### What `business.mod` has today (unchanged from proposal 4)

| Class | Parent | Ends |
| --- | --- | --- |
| `PartyPartyRelationship` | **`Party`** | none declared |
| `CustomerSupplierRelationship` | `PartyPartyRelationship` | `customer` (Party), `supplier` (Organization) |
| `B2BCustomerSupplierRelationship` / `B2CCustomerSupplierRelationship` | `CustomerSupplierRelationship` | narrow `customer` to Organization / Person |
| `B2CCustomerSupplierResponsibleParty` | `PartyPartyRelationship` | `responsibleParty` (Person) ↔ a B2C *relationship* |
| `EmploymentPosition` | **`PartyPartyRelationship`** | (a position: organization, parent/child positions, job) |
| `EmploymentPositionStaffing` | `PartyPartyRelationship` | `employee` (Person) ↔ `employmentPosition`; `role` (being fixed, P7) |
| `EmploymentPositionRelationship` | `PartyPartyRelationship` | **`first…` + `first…Role`, `second…` + `second…Role`** (positions) |

### Proposal 4's issues, resolved

| # | Issue | Proposal 4 | Proposal 5 |
| --- | --- | --- | --- |
| P1 | `PartyPartyRelationship` extends `Party` | Extend `DataObject` | **Withdrawn: deliberate.** Relationships have channels of their own (below). |
| P2 | No generic ends, so "every relationship of P" can't be asked | `firstParty` / `secondParty` | **Superseded:** participants are assignments, any number of them. `P.heldRoles` answers it. |
| P3 | `EmploymentPosition` is a slot, not a relationship | Extend `DataObject` | **Later:** a `RelationshipRole` subclass (§ Employment positions and staffing) |
| P4 | Staffing and position relationships have positions as ends | A common base | **Later:** staffing is an assignment to a position (same section) |
| P5 | `B2CCustomerSupplierResponsibleParty` relates a person to a relationship | Same base as P4 | **Resolved:** assignments in the B2C relationship, role *Financially responsible*, ranked |
| P6 | No validity period | `existenceTimeRange` | **Resolved:** inherited from `DataObject`, by assignments and relationships |
| P7 | `EmploymentPositionStaffing.role` not listed | Bug | **Being fixed**, unchanged |

### Relationships are parties: why

- **Relationships have communication channels of their own**, like organizations: a dedicated email address for a customer–vendor relationship, a family messaging group. A relationship is a form of organization between parties.
- **A relationship can therefore hold roles in another relationship**, e.g. a whole family group as financially responsible.
- **Caveat:** queries meant for persons or organizations filter by class, since relationships are parties too.
- **Storage:** relationships aren't stored in the same table as persons or organizations (persons and organizations aren't in one table today either). If ever useful, one table can hold several classes, distinguished by `objectDescriptorId` (document 2, T1), as is already done for subclasses of `Organization`.

### Relationship types are prototypes; classes only for new properties

- **A relationship type is a seeded prototype**, named as such, e.g. "B2C customer–supplier relationship". Its `RelationshipRole`s define its participants: *Customer* exactly 1 (`assigneeDescriptors`: Person), *Supplier* exactly 1 (Organization).
- **B2B and B2C** differ only in the class allowed as customer, so they become two prototypes rather than two subclasses, once nothing depends on them as classes (migration step 2).
- **A relationship class is only needed for properties of its own.** Orders, for example, belong to the supplier's assignment, not to the relationship (next subsection).

### Orders: on the supplier's assignment

`RelationshipSupplierAssignment` extends `RelationshipRoleAssignment` and adds `orders` (to-many, inverse of the order's `supplierAssignment`, names illustrative). Its role restricts it to *Supplier* through `assignmentDescriptor`.

- **An order is tied to the supplier it was placed with.** If Bright Smiles hands Emma over to another practice in March, the orders placed before then stay with Bright Smiles' assignment and its period. That also works if a relationship ever has several suppliers.
- **From the customer side**, it's one more step: relationship → supplier assignments → orders. It's still a simple inverse.

### Communication channels: a baseline and overrides

- **The relationship's channels are the baseline:** everyone taking part in R1 is reached through R1's email address or messaging group.
- **An assignment can extend or override them:** an additional channel (a weekly email summary), or an explicit opt-out.
- **An opt-out is a known null** (document 1, rule 6), so "not set, use the relationship's" stays distinct from "set to nothing".
- **Effective channels compose along assignment → relationship**, the same way `effectiveIdentityProviders` composes up the parent chain (rule 4).
- The properties on assignments are to be defined with the first use case (R5).

### Stored as rows, not JSON in the relationship

Storing the roles and assignee ids as JSON in the relationship's row was considered and rejected:

| Concern | JSON in the row | Assignment rows |
| --- | --- | --- |
| Referential integrity | no foreign keys inside JSON | foreign keys on `party`, `relationshipRole`, `assignee` |
| "My suppliers" with a period | GIN finds candidates, but ranges inside JSON can't be indexed | two index-only lookups |
| Assignments with properties (subclasses) | embedded values: no identity, no typed columns | ordinary mod objects |
| Concurrent edits (members added to a family group) | both rewrite the same row | one row each |
| Branch merges, operation log | every change touches one property | assignments merge independently |

**Reading still takes one round trip:** a relationship and its assignments can be fetched together, with the assignments aggregated in SQL (`json_agg`), so the client gets them in one read.

### Example: Emma's orthodontic treatment (R1)

**The prototypes and their roles.** The customer–supplier part is defined once and reused by every kind of treatment:

```
"B2C customer–supplier relationship"     (prototype)
   ├─ role: Customer                 1..1   assignee: Person
   └─ role: Supplier                 1..1   assignee: Organization, assignment: RelationshipSupplierAssignment
        ▲ type
"Orthodontic treatment"                   (prototype)
   └─ role: Financially responsible  0..*   ranked, assignment: ResponsiblePartyAssignment
        ▲ type
R1                                        (instance)
```

```jsonc
// seeds (module paths illustrative)
{
    "b2cCustomerSupplierRelationshipType": {
        "prototype": "business.mod/data/model/party-party-relationship",
        "values": {
            "identifier": "b2cCustomerSupplierRelationship",
            "name": "B2C customer–supplier relationship",
            "isType": true,
            "relationshipRoles": [{"@": "customerRelationshipRole"}, {"@": "supplierRelationshipRole"}]
        }
    },
    "customerRelationshipRole": {
        "prototype": "business.mod/data/model/party/relationship-role",
        "values": {
            "party": {"@": "b2cCustomerSupplierRelationshipType"},
            "role": {"@": "customerRole"},
            "participantCardinalityRange": "1..1",
            "assigneeDescriptors": [{"@": "personDescriptor"}]
        }
    },
    "supplierRelationshipRole": {
        "prototype": "business.mod/data/model/party/relationship-role",
        "values": {
            "party": {"@": "b2cCustomerSupplierRelationshipType"},
            "role": {"@": "supplierRole"},
            "participantCardinalityRange": "1..1",
            "assigneeDescriptors": [{"@": "organizationDescriptor"}],
            "assignmentDescriptor": {"@": "relationshipSupplierAssignmentDescriptor"}
        }
    },
    "orthodonticTreatment": {
        "prototype": "business.mod/data/model/party-party-relationship",
        "values": {
            "identifier": "orthodonticTreatment",
            "name": "Orthodontic treatment",
            "isType": true,
            "type": {"@": "b2cCustomerSupplierRelationshipType"},
            "relationshipRoles": [{"@": "financiallyResponsibleRelationshipRole"}]
        }
    },
    "financiallyResponsibleRelationshipRole": {
        "prototype": "business.mod/data/model/party/relationship-role",
        "values": {
            "party": {"@": "orthodonticTreatment"},
            "role": {"@": "financiallyResponsibleRole"},
            "participantCardinalityRange": "0..*",
            "isRanked": true,
            "assignmentDescriptor": {"@": "responsiblePartyAssignmentDescriptor"}
        }
    },

    "customerRole":               {"object": "business.mod/data/instance/party/role/customer.mjson"},
    "supplierRole":               {"object": "business.mod/data/instance/party/role/supplier.mjson"},
    "financiallyResponsibleRole": {"object": "business.mod/data/instance/party/role/financially-responsible.mjson"},
    "personDescriptor":           {"object": "business.mod/data/model/party/person.mjson"},
    "organizationDescriptor":     {"object": "business.mod/data/model/organization/organization.mjson"},
    "relationshipSupplierAssignmentDescriptor": {"object": "business.mod/data/model/party/relationship-supplier-assignment.mjson"},
    "responsiblePartyAssignmentDescriptor":     {"object": "business.mod/data/model/party/responsible-party-assignment.mjson"}
}
```

**R1, property by property:**

| Property | Value | Source |
| --- | --- | --- |
| `type` | → Orthodontic treatment | stored |
| `name` | "Emma – Bright Smiles treatment" | stored |
| `existenceTimeRange` | 2026-09-01 → (open) | stored, inherited from `DataObject` |
| `emailAddresses` | `emma-treatment@brightsmiles.example` | stored, inherited from `Party` (the baseline channel) |
| `effectiveRelationshipRoles` | Customer 1..1, Supplier 1..1, Financially responsible 0..* (ranked) | from the type chain |
| `roleHolders` | → a1 … a5 | inverse of `RelationshipRoleAssignment.party` |
| `assigneesByRole` | Customer → [Emma], Supplier → [Bright Smiles], Financially responsible → [Dad, Mom, Grandma] | derived |
| `customer` / `supplier` | Emma / Bright Smiles | derived, store nothing |

**The assignments:**

| | Class | `party` | `relationshipRole` | `assignee` | `ranking` | Own properties |
| --- | --- | --- | --- | --- | --- | --- |
| a1 | `RelationshipRoleAssignment` | R1 | Customer | Emma | | |
| a2 | `RelationshipSupplierAssignment` | R1 | Supplier | Bright Smiles | | `orders` |
| a3 | `ResponsiblePartyAssignment` | R1 | Financially responsible | Dad | 1 | `customerWantsSMSReminders`: true |
| a4 | `ResponsiblePartyAssignment` | R1 | Financially responsible | Mom | 2 | `customerWantsEmailReminders`: true |
| a5 | `ResponsiblePartyAssignment` | R1 | Financially responsible | Grandma | 3 | |

**When R1 is saved:** Customer 1 ✓, Supplier 1 ✓, Financially responsible 3 ✓ with rankings 1, 2, 3 unique ✓, a3–a5 of the required class ✓. If Bright Smiles hands over to another practice, that's two Supplier assignments with consecutive periods, still exactly 1 at any instant.

### Migration in two steps

1. **Add the new model alongside the old.**
   - Seed the roles and the relationship prototypes with their `RelationshipRole`s.
   - Create assignments from the `customer` / `supplier` columns and from `B2CCustomerSupplierResponsibleParty` rows, with rankings from existing data, or 1, 2, 3 in creation order.
   - Redefine `customer` and `supplier` as derived properties over the assignments, so readers keep working.
   - Where `OrganizationRole` / `OrganizationRoleAssignment` are already implemented: `organization` → `party`; `assignedParty` → `assignee`; the assignment's `party` is set from `organizationRole.organization`; `organizationRole` → `relationshipRole`. Per-pillar role instances holding no values of their own can be folded into the prototype's role, with their assignments pointed at it. Otherwise they stay valid (V1).
2. **Remove the old.** Drop the old columns and the `B2CCustomerSupplierResponsibleParty` class. Turn the B2B/B2C subclasses into prototypes once nothing depends on them as classes.

### Employment positions and staffing *(mapped now, to implement later)*

The employment classes have the same shape: a person in a role with an organization, over a period. They're mapped onto the same pair, so the design accounts for them, but **implementation is deferred** to a later iteration. Meanwhile, the P7 fix proceeds as planned.

| Today | Later |
| --- | --- |
| `EmploymentPosition` (extends `PartyPartyRelationship`) | **A `RelationshipRole` subclass.** `party` = the organization; adds `job` and parent/child positions. `participantCardinalityRange` is the position's headcount, e.g. 1..1 for a single seat. |
| `EmploymentPositionStaffing` (`employee` ↔ `employmentPosition`) | **A `RelationshipRoleAssignment` subclass.** `relationshipRole` = the position, `assignee` = the employee, `party` = the organization, `existenceTimeRange` = the employment period |
| `EmploymentPositionStaffing.role`: the functional role of the job (HR Specialist, Payroll Manager), defining what the person can do (P7) | **Candidate: the position's `role`**, with the role's `rules` defining the actions. It stays on the staffing if it can differ between two people hired into the same position (E1). |
| `EmploymentPositionRelationship` (position ↔ position, with first/second roles) | Reporting lines as parent/child positions. Other position–position links to review (E2). |

**What this gains:**
- `P.heldRoles` includes the jobs a person holds.
- Headcount is checked by the same validation (V3, V4).
- Job history comes from `existenceTimeRange`.
- Access control reads job roles the same way as pillar roles.

## Pillars (decision: extends Organization)

A Pillar is a governed area of a control center: a named focus (Safety, Quality, Environment, Delivery…) with one owner, n delegates, and an ordered list of KPIs.

**Decision — shape (b): `Pillar` extends `Organization`.** A pillar *is* a group of people (owner + delegates + whoever they convene) organized around a purpose — as org-like as a control center. Consequences:

- Owner/delegates come free through `RelationshipRole`s on the Pillar prototype: **"Pillar Owner" (1..1)** and **"Pillar Delegate" (0..*)**, with rules. **Proposal 5:** real pillars don't get per-instance role copies. Parties are attached through `RelationshipRoleAssignment`s whose `party` is the pillar (§ Roles and membership, example).
- Pillars appear in the same party-membership queries as everything else ("who participates in X", "what is party P's role at org O").
- Provisioning (identity providers, applications) inherits through the org parent chain (rule 4) like any other org.
- Open capacity for growth: co-owners, per-pillar stakeholder groups, additional roles — all data, no schema change.

**Placement:** pillar prototypes are domain seeds (manufacturing.mod — Safety, Quality, Environment, Delivery…), but the class is generic enough to live in business.mod if non-manufacturing governance adopts it (a board committee is a pillar-shaped org). Start in manufacturing.mod; hoisting is a rename if needed.

**Changed in proposal 4:** `keyPerformanceIndicators` and `successCriteria` move to `Organization` (§ KPIs), so `Pillar` inherits them. Pillar prototypes still seed them.

```jsonc
// pillar.mjson
{
    "root": {
        "name": "Pillar",
        "description": "A governed focus area of a control center: an organization of responsible people (owner + delegates via RelationshipRole), holding an ordered list of KPIs. Pillar prototypes seed role pairs, success-criteria whitelists, and default KPI sets.",
        "extends": "business.mod/data/model/organization/organization.mjson",
        "propertyDescriptors": []
    }
}
```

Membership of a pillar in its control center is ordinary org parentage (pillar parented by the CC), so no dedicated association is needed.

Pillar prototypes carry the default `successCriteria` whitelist — e.g. Safety may allow only "On/Below Target" (lower is better) while Delivery allows "On/Above Target".

Seed sketch (per-pillar, e.g. Safety):

```jsonc
// safety-pillar-prototype
{
    "name": "Safety",
    "type": "Pillar",                        // type of pillar
    "successCriteria": ["On Target", "On/Below Target"],
    "relationshipRoles": [                   // Owner and Delegate are inherited from "Pillar"; shown: a Safety-only role
        {"@": "Safety Champion", "role": "Safety Champion", "participantCardinalityRange": "0..1"}
    ],
    "keyPerformanceIndicators": [ /* default KPIs, by KPI prototype (§ KPIs) */ ]
}
```

---

## KPIs

> A Key Performance Indicator (KPI) is a quantifiable measure used to evaluate how well an organization, team, or project is achieving specific goals over time.

**So KPIs attach to `Organization`.** Control centers, pillars, work divisions and boards all hold them through the same association.

### Naming *(proposal 4.1)*

**A performance indicator isn't key in itself. It's key *for* an organization**, the one that chose to track it on its board. The same indicator (*Plant A scrap rate*) can be key for the Plant CC and for its Quality pillar, and merely available to others.

| Concept | Name | Why |
| --- | --- | --- |
| The measure | **`PerformanceIndicator`** | A generic measure of performance, whoever tracks it |
| An organization treating it as key | **`OrganizationKeyPerformanceIndicator`** (one instance per organization and indicator) | "Key" is a property of this pairing, so it's in the association's name, like `OrganizationDeviceAllocation` |
| On `Organization` | **`keyPerformanceIndicators`** (to-many association objects, sorted by `order`) | The organization's KPIs: its board |
| | **`performanceIndicators`** (inverse of `measuredOrganization`) | The indicators measuring this organization, key for it or not |
| On `PerformanceIndicator` | **`organizationKeyPerformanceIndicators`** | Every organization for which this indicator is key |

- **Class names stay singular**, like `RelationshipRole` and `OrganizationDeviceAllocation`: each instance is one pairing of one organization with one indicator. The plural goes on the to-many property: `Organization.keyPerformanceIndicators`.
- **"KPI" in prose** means an indicator in an organization's `keyPerformanceIndicators`.

### On `Organization` *(moved from `Pillar`)*

```jsonc
{"@": "keyPerformanceIndicators", "cardinality": "-1", "type": "ref", "target": "organization-key-performance-indicator.mjson", "inverse": "organization"},
{"@": "successCriteria", "cardinality": "-1", "type": "ref", "target": "criteria.mjson",
 "description": "whitelist of green conditions allowed for KPIs listed by this organization; unset = no restriction; usually inherited from the organization's prototype"}
```

### `PerformanceIndicator`: prototypes are the generic definitions, instances measure one organization

Proposal 3 says "a KPI is a generic concept used across many organizations", and lists KPI → KPI among the prototype pairs. Proposal 4 makes the split explicit:

| | KPI **prototype** (e.g. *Scrap rate*) | KPI **instance** (e.g. *Plant A scrap rate*) |
| --- | --- | --- |
| Is | the generic definition, shared across organizations | the indicator for one measured organization |
| Holds | name, the quantity type of the target (the target's `type`), default green condition, display format, default target | **`measuredOrganization`**, its own target (overriding the default), measured values |
| Lives | business.mod / manufacturing.mod seeds | data |

```jsonc
// performance-indicator.mjson
{
    "root": {
        "name": "PerformanceIndicator",
        "description": "A measurable indicator with a quantity target, a green condition, and a display format. Prototypes are generic definitions; instances measure one organization, and can be listed by several organizations' boards through associations.",
        "propertyDescriptors": [
            {"@": "name",               "cardinality": 1,     "type": "string"},
            {"@": "type",               "cardinality": "0..1","type": "ref", "target": "performance-indicator.mjson", "inverse": "typeInstances"},
            {"@": "measuredOrganization","cardinality": "0..1","type": "ref", "target": "organization.mjson", "inverse": "performanceIndicators",
             "description": "the organization whose performance this instance measures (e.g. Plant A); unset on prototypes"},
            {"@": "target",             "cardinality": 1,     "type": "ref", "target": "quantity.mjson"},
            {"@": "greenCondition",     "cardinality": 1,     "type": "ref", "target": "criteria.mjson"},
            {"@": "displayFormat",      "cardinality": "0..1","type": "ref", "target": "display-format.mjson", "description": "unset → sensible default per the target's quantity type/unit"},
            {"@": "organizationKeyPerformanceIndicators","cardinality": "-1","type": "ref", "target": "organization-key-performance-indicator.mjson", "inverse": "performanceIndicator"},
            {"@": "measurements",       "cardinality": "-1",  "type": "ref", "target": "performance-indicator-measurement.mjson", "inverse": "performanceIndicator"}
        ]
    }
}
```

- **Listing is not measuring.** The same KPI instance (*Plant A scrap rate*) can be listed by the Plant CC's board and by its Quality pillar's board, at different positions. It is measured once.
- **Reports (deferred), unchanged:** a KPI is associated with visualizations, e.g. a "4-Boxer". This generalizes as a **Report** concept with typed instances, attached later without breaking anything.

### `OrganizationKeyPerformanceIndicator` *(replaces `PillarKpiAssociation`)*

```jsonc
// organization-key-performance-indicator.mjson
{
    "root": {
        "name": "OrganizationKeyPerformanceIndicator",
        "description": "A performance indicator that an organization treats as key: its membership in the organization's list, with position and visibility there.",
        "propertyDescriptors": [
            {"@": "organization", "cardinality": 1, "type": "ref", "target": "organization.mjson", "inverse": "keyPerformanceIndicators"},
            {"@": "performanceIndicator", "cardinality": 1, "type": "ref", "target": "performance-indicator.mjson", "inverse": "organizationKeyPerformanceIndicators"},
            {"@": "order",        "cardinality": 1, "type": "string", "description": "sortable-in-place position (fractional indexing) for drag-reorder UX"},
            {"@": "visibility",   "cardinality": 1, "type": "boolean", "description": "shown/hidden on this organization's board"}
        ]
    }
}
```

- Decisions carried over: order and visibility belong to the *membership*, and a KPI appears at most once per organization.
- **Validation, per association:** the KPI's effective `greenCondition` must be in the organization's effective `successCriteria`, if that is set.
  - Because a KPI can be listed by several organizations, it must satisfy every one of their whitelists.
  - A Safety pillar (On/Below only) and a Delivery pillar (On/Above only) can therefore never list the same KPI. That's intended: a KPI's direction doesn't change with the board.
- **Migration from `PillarKpiAssociation`:** rename the class and the `pillar` property to `organization`. Pillars are organizations, so existing rows stay valid.

### Measured values *(new)*

Proposal 3 has targets and green conditions, but nowhere to record actual values. Proposed:

```jsonc
// performance-indicator-measurement.mjson
{
    "root": {
        "name": "PerformanceIndicatorMeasurement",
        "description": "The measured value of a performance indicator for one period.",
        "propertyDescriptors": [
            {"@": "performanceIndicator", "cardinality": 1,     "type": "ref", "target": "performance-indicator.mjson", "inverse": "measurements"},
            {"@": "period",  "cardinality": 1,     "type": "range", "description": "the time range measured (shift, day, week, month)"},
            {"@": "value",   "cardinality": 1,     "type": "ref", "target": "quantity.mjson", "description": "same quantity type as the KPI's target"},
            {"@": "source",  "cardinality": "0..1","type": "string", "description": "manual, computed, or an origin system"},
            {"@": "comment", "cardinality": "0..1","type": "string"}
        ]
    }
}
```

- **Green or not is derived, not stored:** `greenCondition(value, target)`. Comparing is only possible within a quantity type (§ Quantity algebra), which the model already guarantees by typing.
- **One measurement per KPI and period.**
- **Corrections are updates**, so the history comes from the operation log (document 3, §7). No audit table is needed.
- **Targets that change over time** (a 2027 target replacing the 2026 one) are open (K3). Today `target` is a single value.

---

## Quantities: VIM-aligned quantity types with dimensional algebra

Replaces mod's `PhysicalQuantity` / `PhysicalDimension` with a single typed class. The renaming rationale and VIM alignment:

| VIM / ISO 80000 concept | In this design |
| --- | --- |
| quantity (VIM 1.1) — property with a magnitude, expressible as number × unit | `Quantity` instance: `name`, `value`, `unit`, `type` |
| kind of quantity (VIM 1.2) — aspect common to mutually comparable quantities | **a quantity type: a `Quantity` prototype instance**, e.g. "Length" — one mechanism, not a parallel concept |
| unit of measurement (VIM 1.9) | `Unit` |
| quantity value (VIM 1.19) — number-and-reference pair | `value` + `unit` on the instance |
| quantity dimension (VIM 1.7) — algebraic product of base-quantity powers (Speed = L·T⁻¹) | **`composition` on prototype instances:** a list of (base type, exponent) pairs — the algebra as data, which the old class shape could not express |
| system of quantities (VIM 1.3) | the seeded prototype population |

The prototype mechanism makes VIM's "mutually comparable" relation executable: two quantities are mutually comparable when they share a type. That is also what makes green-condition comparisons type-safe — comparison is only meaningful within a type, and the model prevents cross-type comparison structurally (`target` and measured quantity typed identically).

**Terminology:** in prose, a **quantity type** is a `Quantity` prototype (Length, Speed, …), reached through a quantity's `type` property, like every other prototype in this design. Not to be confused with the `type` key of a property descriptor in the mjson snippets (`"type": "ref"`), which is the descriptor's value type.

**Type rules** *(restated in proposal 5)*: quantity types obey document 2's type rules like any other prototype. Only prototypes can be types (T2). A quantity type in use can't be deleted (T4). A type chain can't loop.

Standards posture: **VIM-aligned in concepts. Two deliberate divergences: VIM's "kind of quantity" is called a quantity *type*, and it is implemented as a prototype instance of the same class.** Money is an extension beyond ISO 80000's physical scope (VIM's general quantity definition already covers counts and ordinal quantities, and points at economics; Money is an extension in the same direction).

### Class and seeds

```jsonc
// quantity.mjson
{
    "root": {
        "name": "Quantity",
        "description": "A quantity: a named value with a unit, typed by a quantity type prototype (Length, Time, Ratio, …). Quantity types are prototype instances of this same class; derived types carry a composition of base types (dimensional algebra), per VIM 1.2 / 1.7.",
        "propertyDescriptors": [
            {"@": "name",         "type": "string", "cardinality": 1},
            {"@": "value",        "type": "number", "cardinality": "0..1", "description": "unset on prototypes (flavor a: no operational data)"},
            {"@": "type",         "type": "ref",    "cardinality": "0..1", "target": "quantity.mjson", "inverse": "typeInstances", "description": "the quantity type of this quantity; unset only on root abstract types"},
            {"@": "unit",         "type": "ref",    "cardinality": "0..1", "target": "unit.mjson", "description": "must be in the effective possibleUnits of the type chain"},
            {"@": "possibleUnits","type": "ref",    "cardinality": "-1", "target": "unit.mjson", "description": "prototype-side whitelist; hand-curated"},
            {"@": "wholeNumbers", "type": "boolean", "cardinality": "0..1", "description": "value-domain (not presentation): integer vs decimal; presentation lives on DisplayFormat"}
        ]
    }
}
```

Note `composition` is embedded below; `possibleUnits` is hand-curated (nobody wants every combinatorial derived unit in a picker), validated against the structural rule that each listed unit's composition must match the type's composition.

```jsonc
// composition of a derived type — property descriptor on Quantity
{"@": "composition", "type": "ref", "cardinality": "-1",
 "target": "quantity-composition-entry.mjson", "inverse": "derivedType",
 "description": "dimensional algebra (VIM 1.7): list of (base type, exponent) pairs. Empty/absent = base type. E.g. Speed = [{Length,1},{Time,-1}]."}
```

```jsonc
// quantity-composition-entry.mjson (embedded join)
{
    "root": {
        "name": "QuantityCompositionEntry",
        "propertyDescriptors": [
            {"@": "derivedType", "type": "ref", "target": "quantity.mjson", "cardinality": 1},
            {"@": "baseQuantity", "type": "ref", "target": "quantity.mjson", "cardinality": 1, "description": "a base type prototype"},
            {"@": "exponent", "type": "number", "cardinality": 1}
        ]
    }
}
```

**Seed prototypes** (base = no composition):

| Quantity type | Composition | Signature units (possibleUnits) |
| --- | --- | --- |
| Length | base | m, mm, km, in… (conversion factors to m) |
| Time | base | s, min, h, day |
| Mass | base | kg, g, t |
| Count | base | units, parts (wholeNumbers: true) |
| Ratio | base (VIM "dimensionless", dimension one) | %, fraction (`wholeNumbers`: false; 0.85 and 85% are the same quantity, different displays) |
| Money | base (extension beyond ISO 80000) | USD, EUR (locale rendering via DisplayFormat) |
| Speed | Length¹ · Time⁻¹ | km/h, m/s, mph |
| Throughput | Count¹ · Time⁻¹ | units/h, units/min |
| Takt | Time¹ · Count⁻¹ | s/unit |
| Unit cost | Money¹ · Count⁻¹ | USD/unit |
| Scrap rate | Count¹ · Count⁻¹ → Ratio | % (derives why scrap rates compare across plants) |

### Unit

```jsonc
// unit.mjson
{
    "root": {
        "name": "Unit",
        "description": "A unit of measurement (VIM 1.9), with a composition in base units for dimensional algebra and a conversion factor to the type's canonical unit.",
        "propertyDescriptors": [
            {"@": "name",           "type": "string", "cardinality": 1},
            {"@": "symbol",         "type": "string", "cardinality": "0..1", "description": "display short form: %, km/h, USD"},
            {"@": "conversionFactor","type": "number", "cardinality": "0..1", "description": "factor to the canonical unit of the quantity type; enables cross-unit math (km ÷ h, m ÷ min). Exact: see § Quantity algebra, Exactness"},
            {"@": "composition",    "type": "ref", "cardinality": "-1", "target": "unit-composition-entry.mjson", "inverse": "unit", "description": "expression in base units, mirroring quantity type compositions: km → [{Length,1}], h → [{Time,1}], km/h → [{Length,1},{Time,-1}]"}
        ]
    }
}
```

### Inference rules (data lookup, no behavior)

Unchanged in principle. § Quantity algebra below makes them precise.

1. **Operation** (e.g. divide distance by time): compute the resulting composition by summing exponents over base types (L¹T⁰ ÷ L⁰T¹ = L¹T⁻¹).
2. **Type inference:** find the prototype Quantity whose `composition` matches → that prototype is the result's `type`. If no seeded type matches, **refuse** — an unspeakable result is information, not a bug; extend the seed list instead of generating anonymous types.
3. **Unit inference:** intersect operand unit compositions the same way (`km ÷ h = km/h`), applying `conversionFactor` when the derived unit's factors must reconcile (`m ÷ min` → `m/min` with the value converted).
4. **Validation:** an instance's `unit` must be in the effective `possibleUnits` of its type chain (multi-hop rule 5); curated possibleUnits must obey the type's composition.

---

## Quantity algebra *(new: elaborates the inference rules)*

The quantity types, compositions, units and factors are data. **The algebra is one generic piece of code** that reads them. No code is specific to Speed, Throughput or any other type.

### Compositions compile to exponent vectors

- **Base axes** are the base types: Length, Time, Mass, Count, Money (and others as they are seeded).
- **Every quantity type and every unit compiles to a vector** of exponents over those axes, with a canonical key, e.g. Speed → `{Length: 1, Time: -1}` → `"Length1.Time-1"` (axes ordered by id).
- **Ratio is the zero vector, not an axis.** That's what makes Count¹ · Count⁻¹ cancel to Ratio: the exponents of Count sum to zero. The seed table lists Ratio as "base". In the algebra it's the type whose vector is all zeros.
- **The registry** (quantity types by vector key, units by symbol and by vector key) is built once from the seeded prototypes, client-side. Workers don't cache it (§ Storage).

### Operations

| Operation | Requires | Value | Result vector | Result unit | Result type |
| --- | --- | --- | --- | --- | --- |
| `a.plus(b)`, `a.minus(b)` | same type | `b` converted to `a`'s unit, then added | `a`'s | `a`'s | `a`'s |
| `a.times(b)` | — | `a.value × b.value` | `a + b` (exponents added) | compound: factor `a.f × b.f`, vector `a + b` | inferred |
| `a.dividedBy(b)` | `b.value ≠ 0` | `a.value ÷ b.value` | `a − b` | compound: factor `a.f ÷ b.f`, vector `a − b` | inferred |
| `a.pow(n)` | integer `n` | `a.valueⁿ` | `n·a` | factor `a.fⁿ` | inferred |
| `a.to(u)` | `u`'s vector = `a`'s | `a.value × a.unit.f ÷ u.f` | unchanged | `u` | `a`'s |
| `a.compare(b)` (green conditions) | same type | both in the type's canonical unit | — | — | — |
| `sum`, `average`, `min`, `max` | same type for all | over values converted to one unit | unchanged | that unit | that type |

Adding or comparing requires **the same type**, not only the same vector. Two types that share a vector (below) can't be added.

### Type inference, precisely

For a result vector *v*:

1. **No type has vector *v*** → **refuse**, as decided (takeaway 10), but only when the result is **materialized** (next subsection).
2. **One type** → that type.
3. **Several types share *v*** → the type the context **expects**: the KPI target's type, or the type of the property receiving the value. If there's no context, refuse as ambiguous.
   - **Examples:** Energy and Torque share M·L²·T⁻². Several Ratio-like types (Scrap rate, Yield, OEE) would all be the zero vector if seeded as separate types.
   - **Seeding rule:** types that share a vector are allowed, but every operation producing that vector needs a context.

### Intermediate results

Refusing every unnamed vector would reject valid formulas whose **intermediate** steps have no name. For example, `(parts × cycleTime) ÷ (shiftLength × parts)` passes through Count·Time before reaching Ratio.

**Proposal:** inside one evaluation, intermediate results carry their vector without a type. The refusal applies when a result is **materialized**: assigned to a property, stored, compared, or displayed. This keeps takeaway 10 (no anonymous types ever exist as data) and lets formulas be written naturally (Q1).

### Unit inference

1. Compute the compound unit: its factor (product or quotient of the operands' factors) and its vector.
2. **Look up a seeded unit with the same vector and factor**: e.g. km ÷ h → factor 1000/3600 and vector `Length1.Time-1` → the seeded `km/h`.
3. **No seeded unit matches** → a synthesized unit with a display string (`km·h⁻¹`), as recommended in parked items. It's valid for display and conversion, but not added to any `possibleUnits`.
4. **When materializing into a property of a known type**, the result can be converted to the property's preferred unit instead (e.g. throughput always shown in units/h).

### Worked examples

| Operation | Vectors | Type | Result |
| --- | --- | --- | --- |
| 120 km ÷ 1.5 h | Length¹ − Time¹ | Speed | 80 km/h (= 22.2… m/s) |
| 960 units ÷ 8 h | Count¹ − Time¹ | Throughput | 120 units/h |
| 28,800 s ÷ 960 units | Time¹ − Count¹ | Takt | 30 s/unit |
| 12 parts ÷ 960 parts | Count¹ − Count¹ = 0 | Ratio, or Scrap rate if expected | 0.0125 → shown as 1.25 % |
| 4,800 USD ÷ 960 units | Money¹ − Count¹ | Unit cost | 5 USD/unit |
| 120 km + 30 min | Length vs Time | — | **refused**: different types |

### Exactness

- **Conversion factors are exact rationals.** 1 in = 0.0254 m, 1 h = 3600 s and 1 mi = 1609.344 m are all exact. Store `conversionFactor` as an exact decimal string, or as a numerator and denominator, not as a binary float. Chained conversions then compose exactly.
- **Values are decimals**, using a decimal library. The candidates are already listed in mod's `physical-quantity.js`; benchmark before choosing.
- **Rounding happens only for display**, through `DisplayFormat.decimalPlaces`.

### Money

- **Each currency is a unit of Money with no fixed `conversionFactor` to the others.** Exchange rates change over time, so a constant factor would be wrong.
- **Arithmetic across currencies is refused.** Converting with a dated rate is an explicit operation, designed later.
- Arithmetic within one currency, and Money divided by Count (Unit cost), works as usual.

### Affine units (still parked)

If temperatures are needed:
- °C and °F get an `offset` in addition to their factor;
- absolute − absolute gives a temperature **difference**, a separate type with no offset;
- absolute + difference gives an absolute;
- absolute + absolute, and multiplying an absolute, are refused.

### JavaScript API

- **`Quantity` doesn't extend `Number`.** The current `PhysicalQuantity extends Number` lets `a / b` silently drop the units, because JavaScript has no operator overloading.
- **Explicit methods:** `plus`, `minus`, `times`, `dividedBy`, `pow`, `to`, `compare`, `equals`. Each returns a new quantity, with its vector, unit and type inferred as above.
- **`Symbol.toPrimitive`:**
  - `"string"` → the formatted quantity, through its `DisplayFormat`;
  - `"number"` → the value, **only for the Ratio type** (the zero vector). Otherwise it throws, so a units mistake fails loudly instead of producing a plain number.
- **Formulas in mod's expression language:** when an operand is a quantity, arithmetic operators delegate to these methods. A formula can also be **checked when it's defined**, by evaluating it over vectors only, without values. That tells whether it materializes into the type its target expects, before any data exists.

### Storage

- **Quantity types and units are prototype rows** (seeded).
- **Quantity values are embedded in their owner's row**, e.g. a measurement's `value`, rather than one `Quantity` row per number. The embedded columns are:

| Column | Content |
| --- | --- |
| `"valueValue"` | `numeric`: the magnitude, in the unit it was entered in |
| `"valueUnit"` | `uuid` |
| `"valueType"` | `uuid`: the quantity type; usually inherited from the KPI's target and then not stored |
| `"valueCanonical"` | `numeric`: the magnitude in the type's canonical unit, for SQL comparisons, sorting and aggregates |

- **The worker computes `"valueCanonical"` itself, in SQL**, from the `Unit` row (a subselect on a small table, with no worker cache). A client-computed value is never trusted, for the same reason as Q-SEC in document 2.
- **Green conditions can be evaluated in SQL** by comparing canonical values (Q2). That allows "every red KPI under this Plant CC" as a single query.

---

## DisplayFormat: presentation is a distinct concept

The quantitative layer says what a value *is*; the display format says how it is *shown*. Kept separate by design (the flat list merging integer/decimal/%/currency into one "data format" was rejected — % is a unit on Ratio, and "% vs 0.85" was always a display choice).

```jsonc
// display-format.mjson
{
    "root": {
        "name": "DisplayFormat",
        "description": "Presentation-only knowledge for quantities: decimal places, implied units (percent), locale/currency rendering. Prototype-seeded, extensible.",
        "propertyDescriptors": [
            {"@": "name", "type": "string", "cardinality": 1},
            {"@": "decimalPlaces", "type": "number", "cardinality": "0..1"},
            {"@": "impliesUnit", "type": "ref", "target": "unit.mjson", "cardinality": "0..1", "description": "e.g. % format implies the percent unit of Ratio"}
        ]
    }
}
```

Initial seeds (the revised reading of the original four): Number (0 decimals), Decimal, % (implies percent unit), Currency (locale rendering of a Money unit). Later: "Duration (h:mm)", "Per 1000 units" — data inserts, not schema edits.

---

## Parked items

- **CC Admin role:** validate that a control center has exactly one Admin and no Owner; adjust the CC prototype's `RelationshipRole` seeds after validation.
- **Reports / 4-Boxer:** design a `Report` class with typed instances in a later iteration; attach to KPI or organization.
- **Derived units on demand:** seed common derived units vs synthesize at computation time (recommend: seed common, synthesize with display fallback — § Quantity algebra, Unit inference).
- **Unit conversion beyond factors:** temperatures (K/°C/°F) are affine, not multiplicative — rules sketched in § Quantity algebra, still parked.
- **UserPools / Cognito:** deprecated from the core model; org+role-based access control with party membership; map any existing pool as provider-owned integration data. Migration pending; not urgent this iteration.
- **Cross-node CC membership:** if leadership sometimes sits across nodes, relax node-membership constraints to a dataset convention rather than a schema rule.
- **WorkstationType migration consumers:** confirm who/what consumes the type references before choosing the export/import variant.
- **Migration of existing party–party relationships to assignments** (§ Migration in two steps): sequencing with other `business.mod` changes.
- **Employment positions and staffing** (§ Employment positions and staffing): mapped, to implement later. Keep the P7 fix meanwhile.
- **Personal display order** of lists (per user): a user preference, outside this model.

---

## Open questions

| # | Question | Default proposed |
| --- | --- | --- |
| R1 | Role rules: how a role with one party grants rights at another (e.g. CC Admin over its pillars) | Expressed in `RelationshipRole.rules`; none implicit |
| R2 | Minimum cardinality: reported or enforced | Reported |
| R3 | Writing derived properties (`R1.customer = …`) | FRB if the expression can be reversed, otherwise a setter: decided during implementation |
| R4 | Names `assignmentDescriptor` and `assigneeDescriptors` | As proposed |
| R5 | Channel additions and opt-outs on assignments: which properties | Defined with the first use case |
| R6 | `PartyPartyRelationship` now has any number of participants: keep the name? | Keep until migration step 2, then review |
| E1 | Functional role of a job: on the position or on the staffing | On the position, unless it can differ per hire |
| E2 | `EmploymentPositionRelationship` | Reporting lines as parent/child positions; other links to review |
| B1 | Branches: the parent deletes an object a branch still uses | To design in document 3 |
| K1 | Performance indicator prototypes vs instances, with `measuredOrganization` | As proposed |
| K2 | A KPI listed by organizations with incompatible whitelists | Rejected |
| K3 | Targets that change over time | A `PerformanceIndicatorTarget` with `existenceTimeRange`, or keep one target and change it in a branch: to decide |
| K4 | Measurement periods: shift, day, week; time zone | Per KPI prototype; the measured organization's time zone |
| Q1 | Refusing unnamed types only when materialized | Yes |
| Q2 | Canonical value column for SQL comparisons | Yes |
| Q3 | Exact representation of `conversionFactor` | Exact decimal string |

---

## Takeaways (settled decisions, with proposal 4 and 5 changes marked)

1. Type-instance pattern throughout; Workstation the only behavioral subclass; WorkstationType eliminated. **Proposal 5: subclasses also for structure (properties of their own), never for a role or a level.**
2. Node ↔ governing structure via `governingStructure` (0..1) / `governedOrganization` (1); `OrganizationGoverningStructure` in business.mod, "Control Center" a prototype instance, Team/Zone/Plant/Business CCs the level prototypes.
3. **Proposal 5: `RelationshipRole`** (party + role, `participantCardinalityRange`, ranking, rules; usually on prototypes) **and `RelationshipRoleAssignment`** (party, role, assignee, ranking, period; a plain `DataObject`) replace `OrganizationRole` and `OrganizationRoleAssignment`, for organizations and relationships alike. `assigneesByRole` replaces `assignedParties`.
4. Owner/Delegates live on the **Pillar**; the CC likely has only an Admin (pending validation). Delegates are a role, not a person-to-person relationship.
5. **Pillar extends Organization (shape b):** owner/delegates/stakeholders via `RelationshipRole`s on the Pillar prototype ("Pillar Owner" 1..1, "Pillar Delegate" 0..*); pillar-in-CC membership is plain org parentage; appears in all party-membership queries.
6. **Proposal 4: KPIs at the Organization level.** `OrganizationKeyPerformanceIndicator` (order, visibility) replaces `PillarKpiAssociation`; `successCriteria` moves to Organization, seeded by pillar prototypes.
7. Quantities replace PhysicalQuantity/PhysicalDimension: quantity types are **prototype instances of the Quantity class itself** (VIM 1.2 via the type mechanism); dimensional algebra (VIM 1.7) as **composition data on prototypes**; units carry compositions and conversion factors. **Proposal 4: one generic algebra over exponent vectors; Ratio is the zero vector; shared vectors resolved by the expected kind; exact factors; `Quantity` doesn't extend `Number`.**
8. Presentation is a distinct concept: `DisplayFormat` prototype instances (Number, Decimal, %, Currency), never mixed into the value domain.
9. KPI: name, quantity target, greenCondition (Criteria instance, validated against the organization's whitelist), displayFormat; reports deferred but reserved. **Proposal 4: prototypes are the generic definitions; instances measure one organization and hold `PerformanceIndicatorMeasurement`s.**
10. Alignment posture: VIM-aligned in concepts; VIM's "kind of quantity" called a quantity type and implemented as a same-class prototype instance; Money extends beyond ISO 80000's physical scope; unknown derived types are refused, not synthesized. **Proposal 4: refused when materialized; unnamed intermediate results are allowed within one evaluation.**
11. **Proposal 5: relationships are parties**, with channels of their own, and can be assignees in other relationships. Relationship types are prototypes; their participants are assignments, stored as rows. Readable names (`customer`, `supplier`) are derived properties that store nothing.
12. **Proposal 5: one shape per type.** Where a type's prototype defines its roles decides, once, whether assignments link directly to an organization or go through a relationship `Party`.
13. **Proposal 5: responsible parties** are ranked assignments in the B2C relationship. **Orders** are on the supplier's assignment. **Channels** are the relationship's baseline, extended or overridden per assignment.
14. **Proposal 5: employment positions and staffing** map onto `RelationshipRole` and `RelationshipRoleAssignment` subclasses, to implement later.
15. **Proposal 5: branches** have one in-memory instance per branch, and read through to their parent branch live.
