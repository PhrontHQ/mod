# Control Center — Performance Indicator Model, Proposal 6

**Status:** draft for review, revised to match the descriptors and classes generated from it (§ 9).
**Scope:** the performance-indicator part of the Control Center data model: how indicators are defined, measured, calculated and stored. It records the decisions made since proposal 5, and the reasoning behind them, so that someone who wasn't part of the discussion can follow them.
**Not covered here:** the organization governing structure itself (parties, organizations, pillars, roles). Those sections from proposal 5 should be merged with this one; the KPI parts of proposal 5 are superseded as listed in § 7. Section 8 lists the decisions from earlier discussion that this document relies on without restating them.

**Corrections in this revision:**
1. **The LTCR numbers were wrong.** The canonical unit of time is the second, not the hour, so the canonical result is about 1.39 × 10⁻⁹ cases/s, not 5 × 10⁻⁶ cases/h. It's still displayed as 1.0 per 200,000 h (§ 3.5, § 4).
2. **Formulas read canonical numbers.** FRB's arithmetic operators don't call `Quantity` methods, so a formula is written `$numerator.canonicalValue / $denominator.canonicalValue`, not `$numerator / $denominator` (§ 3.3).
3. **Variables reuse `Variable.valueExpression`** from mod, not a new `expression` property. `Variable` gains `identifier` (§ 3.2).
4. **The indicator and the measurement list all their properties**, including those kept from proposal 5: `target`, `greenCondition`, `displayFormat` (§ 3.1, § 3.5).
5. **`measuredOrganization` is removed:** the measurement's `subject` says who is measured. This supersedes K1 of proposal 5 (§ 7).
6. **The validation rules and storage are those implemented** (§ 3.8, § 3.9).

**Revision 2:**
7. **Renamed on `PerformanceIndicator`:** `target` → `performanceTarget`, `greenCondition` → `successCriteria`. Added the optional **`warningCriteria`** (§ 3.1).
8. **`status` is replaced by two booleans** on the measurement: `isPerformanceTargetReached` and `isWarningCriteriaMet` (§ 3.5).
9. **`effectiveTarget` is renamed `effectivePerformanceTarget`**, and declared in the descriptor as a derived property, like `reportedValue` (§ 3.5).
10. **Every validation rule is an `ExpressionValidationRule`** with a criteria, declared in the `.mjson`. Their logic lives in derived properties the criteria read (§ 3.8, § 5.8).

**Revision 3:**
11. **A party's KPIs are `PartyPerformanceIndicator`s,** reached through `Party.keyPerformanceIndicators`. A `PartyPerformanceIndicator` holds the party's own `performanceTarget`, `successCriteria` and `warningCriteria`, overriding the indicator's. It replaces proposal 5's `OrganizationKeyPerformanceIndicator`, and the success criteria whitelist on `Organization` is removed (§ 3.4, § 5.10).
12. **All the performance classes are in mod:** `PerformanceIndicator` and `PerformanceIndicatorVariable` in `mod/data/model`; `PartyPerformanceIndicator`, `PartyPerformanceIndicatorMeasurement` and the properties on `Party` in `mod/data/model/party` (§ 9).
13. **`isPerformanceTargetReached` is renamed `isSuccessCriteriaMet`** (§ 3.5).
14. **Warning criteria are evaluated only when the success criteria aren't met.** What happens when they're met is a business workflow, outside this model (§ 3.5, § 3.6).

**Revision 4:**
15. **Renamed on the measurement:** `period` → `measuredTimeRange`, `calculatedValue` → `calculatedPerformance`, `providedValue` → `providedPerformance`, and the rules and derived property that carry those names. Criteria read `performance` instead of `value`, e.g. `performance <= performanceTarget` (§ 3.5, § 3.6).
16. **Names pending:** `reportedValue` and the `effectiveX` properties keep their names until replacements are chosen (§ 6.12). Relative time ranges, such as rolling 12 months, are a new open question (§ 6.13).

**Revision 5:**
17. **No `effectiveX` properties in the performance classes.** A value looked up from a more general object keeps its plain name. Reading `performanceTarget` returns the object's own value, stored in `_performanceTarget`, else the next object's, the way a JavaScript property falls back to its prototype. The same applies to `successCriteria` and `warningCriteria`, and on the indicator to `quantityType`, `formula` and `displayFormat` (§ 3.1, § 3.4, § 3.5, § 6.12).
18. **`reportedValue` is renamed `performance`** (§ 3.5).

**Revision 6:**
19. **No `effectiveX` left in batches 1–4 either.** Single values keep their plain name and fall back: `RelationshipRole`'s `participantCardinalityRange`, `isRanked`, `assignmentDescriptor`, `assigneeDescriptors` and `rules` to the role's type; `DisplayFormat`'s `decimalPlaces` and `impliesUnit` to its type; `Quantity`'s `composition` to its type; `Organization.identityProviders` to its parent. Merges are `ownX` / `x`: `Quantity`'s `ownPossibleUnits` / `possibleUnits`, `Party`'s `ownRelationshipRoles` / `relationshipRoles` (§ 6.12, § 7).

**Revision 7:**
20. **`DisplayFormat` is removed, and `PerformanceIndicator.displayFormat` with it.** Display is done by converters, attached where a value is shown (a binding, a data mapping), not by the model. A `QuantityToStringConverter` works out the display from the `Quantity` it's given (§ 3.10).
21. **`calculatedPerformance` is stored in the unit performance is reported in:** the performance target's unit, else the indicator's first supported unit. Criteria still compare canonical values (§ 3.5, § 3.6).
22. **The `providedPerformanceConsistent` rule is tabled.** Calculated and provided performance are expected to be mutually exclusive, and comparing them belongs outside the system that calculates (§ 6.9).
23. **mod's `NumberConverter` is fixed and made locale-aware, and `Locale` gains `userLocales`** (§ 3.10).

---

## 1. Summary

- A **`PerformanceIndicator`** is an abstract definition, such as *Lost Time Case Rate* (LTCR). It says what is measured, in which units, from which variables, and how its value is calculated.
- A **`PartyPerformanceIndicator`** is a performance indicator a party treats as key: its place on the party's board, and the party's own performance target, success criteria and warning criteria.
- A **`PartyPerformanceIndicatorMeasurement`** brings everything together for one party and one time range. It holds the indicator, the subject (e.g. Team A), the measured time range (e.g. June 2026), the value of each variable, and the resulting values.
- **Variables** such as `lostTimeCases` and `hoursWorked` are part of the indicator's definition. Their values are `Quantity` instances. Base measures are *not* indicators and are not separate objects.
- Where the data exists elsewhere in the model, a variable's value is **reached through an expression**, e.g. hours worked from the subject's timesheets, rather than typed in. That minimizes user input and the errors that come with it.
- **Calculation patterns** (e.g. *Ratio of sums*) are indicators used as **types**. An indicator inherits its type's formula, and a **`variableMapping`** maps the indicator's own vocabulary (`lostTimeCases`) to the type's generic vocabulary (`numerator`).
- A measurement stores two results: **`calculatedPerformance`**, computed by us, and **`providedPerformance`**, supplied by a user or imported from another system. Keeping both means they can be compared.

---

## 2. Vocabulary

| Term | Meaning | Example |
| --- | --- | --- |
| **Performance indicator** | Abstract definition of something measured and managed | LTCR |
| **Pattern** | A performance indicator that defines a reusable formula in generic terms, used as the `type` of other indicators | *Ratio of sums* |
| **Variable** (`PerformanceIndicatorVariable`) | A named input of an indicator, with a quantity type and supported units | `lostTimeCases`, `hoursWorked` |
| **Base measure** | Descriptive term (from ISO/IEC 15939) for a variable's raw input, such as hours worked. **Not a class in the model.** | Hours worked |
| **Measurement** (`PartyPerformanceIndicatorMeasurement`) | An indicator's values for one subject over one time range | LTCR, Team A, June 2026 |
| **Subject** | The party being measured | Team A, a Zone, a Plant |
| **Quantity** | A value with a unit, typed by a quantity type | 400,000 h; 2 cases |
| **Canonical unit** | For a given combination of base types, the unit whose conversion factor is 1: m, s, m/s, cases/s… | s for time |
| **Formula** | FRB expression computing an indicator's value from parameters (`$…`), in canonical numbers | `$numerator.canonicalValue / $denominator.canonicalValue` |
| **Variable mapping** | On-demand, non-reactive mapping from an indicator's own variable names to its type's variable names | `numerator <- variableValues.lostTimeCases` |
| **`calculatedPerformance`** | The result computed by the Control Center | 1.0 per 200,000 h |
| **`providedPerformance`** | A result calculated outside the Control Center and entered or imported | 1.0 per 200,000 h |
| **`performance`** | The figure boards show and the criteria are evaluated with. Provisionally `providedPerformance` if set, else `calculatedPerformance` (§ 6.1) | 1.0 per 200,000 h |
| **Key performance indicator** (`PartyPerformanceIndicator`) | A performance indicator a party treats as key, with the party's own target and criteria | LTCR on Plant A's Safety Pillar board |
| **`successCriteria`** | `Criteria` meaning the performance target is reached | `performance <= performanceTarget` |
| **`warningCriteria`** | Optional `Criteria`, evaluated when the success criteria aren't met | `performance <= performanceTarget * 1.1` (missed by less than 10%) |

---

## 3. The model

### 3.1 `PerformanceIndicator`

Extends `DataObject`. In `mod/data/model`.

| Property | Stored | Meaning |
| --- | --- | --- |
| `identifier` | yes | Stable, code-friendly name, e.g. `lostTimeCaseRate` |
| `name` | yes | User-facing name (localized) |
| `type` | yes | The pattern this indicator is an instance of, e.g. *Ratio of sums*. Properties not held by the indicator fall back to its type. |
| `quantityType` | yes | The quantity type (a `Quantity` prototype) of the result, e.g. a rate of cases per hours worked |
| `ownSupportedUnits` / `supportedUnits` | own: yes; merged: no | Units the result can be displayed and entered in, e.g. *per 200,000 h* (OSHA) or *per 1,000,000 h*. `supportedUnits` falls back along the type chain, then to the quantity type's possible units. |
| `ownVariables` / `variables` | own: yes; merged: no | The indicator's variables. `variables` merges its own with those inherited along the type chain, keyed by `identifier`; the closest declaration wins. |
| `formula` | yes, usually only on patterns | FRB expression evaluated with a parameters object (`$`). Its result is a number in the canonical unit of `quantityType`. Inherited from the type when absent. |
| `variableMapping` | yes (`jsonb`) | Rules mapping the indicator's own variables to its type's variables (§ 3.3). Not used when the indicator has its own `formula`. |
| `performanceTarget` | yes | Default performance target, of `quantityType`. A `PartyPerformanceIndicator`'s overrides it, and a measurement's overrides both. |
| `successCriteria` | yes | Default `Criteria` meaning the performance target is reached, evaluated with `performance` and `performanceTarget` in canonical units, e.g. `performance <= performanceTarget`. A `PartyPerformanceIndicator` can override it. |
| `warningCriteria` | yes, optional | Default `Criteria` evaluated when the success criteria aren't met, e.g. `performance <= performanceTarget * 1.1` (missed by less than 10%). Only allowed when there are success criteria. A `PartyPerformanceIndicator` can override it. |
| `partyPerformanceIndicators` | inverse | Every party for which this indicator is key |
| `measurements` | inverse | Its `PartyPerformanceIndicatorMeasurement`s |

Naming convention: for collections merged along the `type` chain, `ownX` is what an object declares itself and `x` is the merge (`ownVariables` / `variables`). A single value has one name: reading `quantityType`, `formula`, `performanceTarget`, `successCriteria` or `warningCriteria` returns the indicator's own value (`_x`), else its type's (§ 6.12).

### 3.2 `PerformanceIndicatorVariable`

Extends mod's `Variable`, which gains `identifier` in this revision. In `mod/data/model`.

| Property | Stored | From | Meaning |
| --- | --- | --- | --- |
| `identifier` | yes | `Variable` (new) | Name used in expressions and as the key in `variableValues`, e.g. `hoursWorked` |
| `name` | yes | `Variable` | User-facing name, e.g. "Hours worked" |
| `valueExpression` | yes, optional | `Variable` | FRB expression evaluated with the measurement as its source, reaching the value from elsewhere in the model |
| `performanceIndicator` | yes | own | The indicator (or pattern) declaring the variable; inverse of `ownVariables` |
| `quantityType` | yes | own | E.g. Time for `hoursWorked`, Count for `lostTimeCases` |
| `ownSupportedUnits` / `supportedUnits` | own: yes | own | Units the variable's value can be entered or displayed in. `supportedUnits` falls back to the quantity type's possible units. |

A variable **either** has a `valueExpression` (its value is reached from the model) **or** doesn't (`isEntered`: its value is entered or imported into the measurement's `variableValues`). If the expression returns a plain number, it's taken in the variable's first supported unit (`defaultUnit`), e.g. hours.

Two changes to mod's `Variable` come with this:
- **`name` becomes the user-facing name.** It was described as non-user-facing, while being localizable.
- **`displayName` is deprecated**, kept until existing data is migrated. `valueExpressionScope` isn't used here: the scope is each measurement.

Example, as pseudo-code to be refined when timesheets are modeled:

```
hoursWorked <- subject.timesheets.filter{^measuredTimeRange.contains(timeRange)}.map{hours}.sum()
```

Inside the filter block, `timeRange` is the timesheet's time range and `^measuredTimeRange` is the measurement's. Timesheets aren't modelled yet (§ 6.4), so `timeRange` is indicative, following the `…TimeRange` naming convention.

### 3.3 Patterns as types, and the variable mapping

A pattern defines a formula over **generic** variable names. *Ratio of sums*, for example, declares `numerator` and `denominator` and the formula:

```
$numerator.canonicalValue / $denominator.canonicalValue
```

- **`$` refers to the parameters:** in FRB, an object available independently of the source the expression is evaluated on. The formula therefore needs a parameters object with `numerator` and `denominator` properties.
- **Why `.canonicalValue`:** the parameters are `Quantity` objects. FRB's `/` doesn't call `Quantity.dividedBy`, and `Quantity` refuses to be used as a plain number, so a units mistake fails loudly. The formula therefore divides canonical numbers, and its result is a number in the canonical unit of the indicator's quantity type. The measurement turns it back into a `Quantity` of that type.

A specific indicator such as LTCR uses its own **natural** vocabulary (`lostTimeCases`, `hoursWorked`). Its `variableMapping` builds the parameters object from the measurement:

```json
"variableMapping": {
    "numerator":   {"<-": "variableValues.lostTimeCases"},
    "denominator": {"<-": "variableValues.hoursWorked"}
}
```

- The **source** of the mapping is the measurement, so its expressions follow the shape of the measurement.
- The **target** is the parameters object the formula is evaluated with.
- A mapping rule can combine variables. DART (days away, restricted or transferred) maps:
  `numerator <- variableValues.daysAwayCases.plus(variableValues.restrictedCases).plus(variableValues.transferredCases)`
  or, equivalently in canonical numbers, a pattern whose formula sums several parameters. Which form FRB supports best is part of § 6.8.
- A **mapping**, not a binding: like populating a model object from raw data, it is evaluated on demand and doesn't observe anything.
- An indicator that defines its own formula needs no mapping. Its formula uses its own variable names, and `variableValues` serve directly as the parameters.

### 3.4 `PartyPerformanceIndicator`

Extends `DataObject`. In `mod/data/model/party`. Replaces proposal 5's `OrganizationKeyPerformanceIndicator` (and, before it, `PillarKpiAssociation`).

A performance indicator isn't key in itself: it's key *for* a party, the one that chose to track it on its board. That party can be a control center, a pillar, a team, or any other party.

| Property | Stored | Meaning |
| --- | --- | --- |
| `party` | yes | The party for which the indicator is key; inverse `Party.keyPerformanceIndicators` |
| `performanceIndicator` | yes | The indicator; inverse `PerformanceIndicator.partyPerformanceIndicators` |
| `order` | yes | Sortable-in-place position (fractional indexing) for drag-reorder |
| `visibility` | yes | Shown or hidden on the party's board |
| `performanceTarget` | yes (embedded `Quantity` columns) | The party's performance target, overriding the indicator's, e.g. Plant A aims lower than the default |
| `successCriteria` | yes | The party's success criteria, overriding the indicator's |
| `warningCriteria` | yes | The party's warning criteria, overriding the indicator's |

On `Party` (in mod):

| Property | Meaning |
| --- | --- |
| `keyPerformanceIndicators` | The party's board: its `PartyPerformanceIndicator`s |
| `sortedKeyPerformanceIndicators` | Derived: the same, sorted by `order` |
| `performanceIndicatorMeasurements` | Measurements whose `subject` is the party, whether or not it lists the indicator |

Reading `performanceTarget`, `successCriteria` or `warningCriteria` returns the party's own value, else the indicator's.

**Uniqueness:** a party lists an indicator at most once.

**Resolution, from the most specific to the most general:**

| | Measurement | `PartyPerformanceIndicator` | `PerformanceIndicator` and its type chain |
| --- | --- | --- | --- |
| `performanceTarget` | ✓ (for its measured time range) | ✓ | ✓ |
| `successCriteria` | | ✓ | ✓ |
| `warningCriteria` | | ✓ | ✓ |

**Listing is not measuring.** A measurement finds its `PartyPerformanceIndicator` through its subject's `keyPerformanceIndicators`. A subject can be measured without listing the indicator, e.g. a Zone whose figures roll up to a board higher up. The indicator's target and criteria then apply.

### 3.5 `PartyPerformanceIndicatorMeasurement`

Extends `DataObject`. In `mod/data/model/party`. Replaces proposal 5's `PerformanceIndicatorMeasurement`.

| Property | Stored | Meaning |
| --- | --- | --- |
| `performanceIndicator` | yes | E.g. LTCR |
| `subject` | yes | The party measured, e.g. Team A; inverse `Party.performanceIndicatorMeasurements` |
| `measuredTimeRange` | yes | The time range measured, e.g. June 2026: from 1 June 2026, up to but not including 1 July 2026 (a `Range` of dates) |
| `partyPerformanceIndicator` | derived | The subject's `PartyPerformanceIndicator` for this indicator, if the subject lists it: `subject.keyPerformanceIndicators.filter{performanceIndicator == ^performanceIndicator}.one()` |
| `variableValues` | yes (`jsonb`) | One `Quantity` per variable, keyed by variable `identifier`. Entered values for variables without an expression, and a **snapshot** of the values used for variables with one (§ 3.7). |
| `calculatedPerformance` | yes (embedded `Quantity` columns) | Result computed by the Control Center, in the unit performance is reported in: the performance target's unit, else the indicator's first supported unit (§ 3.6) |
| `providedPerformance` | yes (embedded `Quantity` columns) | Result calculated outside the Control Center, entered by a user or imported. Never modified by a recalculation. |
| `performance` | derived | `providedPerformance` if set, else `calculatedPerformance`. **Provisional** (§ 6.1), kept in one getter so it can change in one place. |
| `performanceTarget` | yes (embedded `Quantity` columns) | Performance target for this measured time range. Reading it returns this value, else the `PartyPerformanceIndicator`'s, else the indicator's |
| `successCriteria`, `warningCriteria` | derived | The `PartyPerformanceIndicator`'s, else the indicator's. A measurement has none of its own. |
| `isSuccessCriteriaMet` | yes | Result of the success criteria for `performance` and `performanceTarget`. Stored so it can be queried in SQL. Unset (unknown) when the value, the target or the criteria are missing. |
| `isWarningCriteriaMet` | yes | Result of the warning criteria. A warning only makes sense when the target isn't reached, so they're evaluated only when `isSuccessCriteriaMet` is `false`; `false` when it's `true`. Unset when there are no warning criteria, or the success result is unknown. |
| `comment` | yes | Free text, carried over from proposal 5 |

Derived properties are declared in the descriptor too (not serialized, read-only), so they're part of the published model.

**Uniqueness:** at most one measurement per (`performanceIndicator`, `subject`, `measuredTimeRange`).

Example:

| Property | LTCR, Team A, June 2026 |
| --- | --- |
| `performanceIndicator` | LTCR |
| `subject` | Team A |
| `measuredTimeRange` | June 2026 |
| `variableValues` | `lostTimeCases`: 2 cases; `hoursWorked`: 400,000 h |
| `calculatedPerformance` | 1.0 per 200,000 h: the formula gives 2 ÷ (400,000 × 3,600 s) ≈ 1.39 × 10⁻⁹ cases/s, converted to the target's unit |
| `providedPerformance` | — (none provided) |

**Reporting units carry the scaling factor.** The formula's result is in the canonical unit (cases per second), then converted to the reporting unit. The scaling factor of OSHA rates is a **unit**, not part of the formula:
- *per 200,000 h* has the conversion factor `1/720000000`, since 200,000 h is 720,000,000 s;
- *per 1,000,000 h* has `1/3600000000`.

One formula therefore serves both.

### 3.6 Calculating a measurement

Implemented by `calculate()`:

1. **Resolve variables** (`resolveVariableValues()`): for each variable with a `valueExpression`, evaluate it with the measurement as source. For variables without one, keep the entered values. Store the results in `variableValues`.
2. **Map** (`parameters()`): evaluate the indicator's `variableMapping` with the measurement as source, producing the parameters object. Without a mapping, `variableValues` are the parameters.
3. **Evaluate:** evaluate the formula (the indicator's own, or inherited from its type) with those parameters. A number becomes a `Quantity` of the indicator's quantity type, in its canonical unit, then converted to the reporting unit: the performance target's unit if there's a target, else the indicator's first supported unit. A `QuantityToStringConverter` can then show it as is. Anything else, such as a division by zero or a missing input, leaves `calculatedPerformance` unset.
4. **Store:** write `calculatedPerformance`, then evaluate the success and warning criteria (`evaluateCriteria()`) and store `isSuccessCriteriaMet` and `isWarningCriteriaMet`. Target and criteria are looked up as in § 3.4. Criteria can read their inputs as `performance` and `performanceTarget`, or `$performance` and `$performanceTarget`.
5. **Check:** when the measurement is saved, the validation rules run (§ 3.8).

### 3.7 Recalculation

- **When it happens:** `calculatedPerformance` is recomputed whenever its inputs change. `providedPerformance` is never modified by a recalculation.
- **Finding what's affected:** the property paths in a variable's expression (e.g. `subject`, `timesheets`, `measuredTimeRange`, `timeRange`, `hours`) identify which changes matter. When a timesheet changes, the affected measurements are those whose `subject` reaches it and whose `measuredTimeRange` contains it. This requires navigating back from a timesheet to its person and the parties they belong to, which will be designed together with timesheets. **Not implemented yet.**
- **When the warning criteria are met:** what happens (a notification, an email, a task…) depends on a business workflow still to be established. It's outside this model, which only stores `isWarningCriteriaMet`.
- **Why inputs are snapshotted:** timesheets get corrected. Without a copy of the inputs used, we couldn't explain an old `calculatedPerformance`, or show that its inputs have since changed.

### 3.8 Validation rules

Rules have a severity: `error` (the object isn't saved) or `warning` (it's saved, and the failure is reported). Severity is a new property of mod's `ValidationRule`.

Every rule is an `ExpressionValidationRule` declared in the class's `.mjson`, with a `Criteria`. When a check needs more than an FRB expression can say, such as parsing an expression or walking its syntax tree, that logic is a derived property of the class, and the criteria reads it (§ 5.8). Each criteria also reads the stored property the rule is about, so the failure is attached to that property.

| Class | Rule | Criteria | Severity |
| --- | --- | --- | --- |
| `PerformanceIndicator` | `formulaParses` | `!formula \|\| formulaSyntaxError == null` | error |
| | `variableMappingParses` | `!variableMapping \|\| variableMappingSyntaxErrors.length == 0` | error |
| | `variableMappingComplete` | `!variableMapping && !formula \|\| missingVariableMappingParameters.length == 0 && unusedVariableMappingParameters.length == 0 && unknownMappedVariableIdentifiers.length == 0` | error |
| | `variableMappingCompatibleQuantities` | `!variableMapping \|\| incompatibleVariableMappingParameters.length == 0` | error |
| | `supportedUnitsAllowed` | `!ownSupportedUnits \|\| unsupportedOwnUnits.length == 0` | error |
| | `variableIdentifiersUnique` | `!ownVariables \|\| duplicateVariableIdentifiers.length == 0` | error |
| | `performanceTargetAllowed` | its own `performanceTarget` (`_performanceTarget`), if set, is of the indicator's quantity type, in a supported unit | error |
| | `warningCriteriaNeedsSuccessCriteria` | `!warningCriteria \|\| successCriteria.defined()` | error |
| `PerformanceIndicatorVariable` | `identifierRequired` | `identifier.defined() && identifier != ''` | error |
| | `valueExpressionParses` | `!valueExpression \|\| valueExpressionSyntaxError == null` | error |
| | `supportedUnitsAllowed` | `!ownSupportedUnits \|\| unsupportedOwnUnits.length == 0` | error |
| `PartyPerformanceIndicator` | `performanceTargetAllowed` | its own `performanceTarget` (`_performanceTarget`), if set, is of the indicator's quantity type, in a supported unit | error |
| `PartyPerformanceIndicatorMeasurement` | `calculatedPerformanceOfIndicatorQuantityType` | `calculatedPerformance` is of the indicator's quantity type | error |
| | `providedPerformanceAllowed` | `providedPerformance` is of the indicator's quantity type, in a supported unit | error |
| | `performanceTargetAllowed` | `performanceTarget` likewise | error |
| | `variableValuesAllowed` | `!variableValues \|\| invalidVariableValueIdentifiers.length == 0` | error |

The syntax-tree helpers the derived properties use are in `performance-indicator-expressions.js`.

The same approach applies to the rules of proposal 5: the role assignment rules V1 and V5 to V8, and the governing structure's branch-coherence rule, are `ExpressionValidationRule`s too. The constraint on reading the stored property is marked with a WARNING next to the derived properties, and a TODO in mod's `ExpressionValidationRule._findValidationProperties` proposes letting a rule declare its properties explicitly.

The rules expect the related objects (the indicator, its type, its variables) to be already fetched. When something is missing, they pass and leave it to the mandatory-property checks (§ 6.10).

### 3.9 Storage (PostgreSQL)

- **`variableMapping`:** one `jsonb` column holding the rules in the `{"<-": expression}` format.
- **`variableValues`:** one `jsonb` column, e.g. `{"lostTimeCases": {"value": "2", "unit": "<uuid>"}, "hoursWorked": {"value": "400000", "unit": "<uuid>"}}`. Values are strings so decimals stay exact. A converter maps it to `Quantity` objects (to write, § 6.10).
- **Embedded `Quantity` columns:** `calculatedPerformance`, `providedPerformance` and `performanceTarget` each have four:
  - `…Value`: `numeric`, the magnitude in the unit it was entered in;
  - `…Unit`: `uuid`;
  - `…Type`: `uuid`, usually inherited from the indicator and then not stored;
  - `…Canonical`: `numeric`, computed by the worker in SQL, so success and warning criteria can be evaluated in SQL.
- **`isSuccessCriteriaMet`, `isWarningCriteriaMet`:** stored as `boolean`, `NULL` meaning unknown, so "every KPI under this Plant CC that misses its target" is one query.
- **Constraints:** `UNIQUE ("performanceIndicator", "subject", "measuredTimeRange")` on measurements; `UNIQUE ("party", "performanceIndicator")` on `PartyPerformanceIndicator`, whose `performanceTarget` is embedded like other quantities.
- **Indexes:** on (`subject`, `measuredTimeRange`) and on (`performanceIndicator`, `isSuccessCriteriaMet`).

---

### 3.10 Displaying and entering quantities *(new in revision 7)*

A model object doesn't pick how it's shown. As everywhere in mod, a **converter** is attached where a value is displayed or entered: a binding (`"<-": "@measurement.performance"` with a `converter`), or a data mapping. A board repeating over a party's KPIs uses one converter for every row, because the converter works out the display from the `Quantity` it's given.

**`QuantityToStringConverter`** (mod, `data/converter`) composes a `NumberConverter`, for the number, and a `UnitToStringConverter`, for units `Intl` doesn't know. Both are created by default and can be adjusted, e.g. `numberConverter.decimals`.

| Case | `convert()` |
| --- | --- |
| Currency: a unit with no conversion factor and an ISO 4217 symbol (USD) | `Intl`'s currency format, with the currency's usual number of decimals |
| Units `Intl` formats (percent, hour, kilometer-per-hour…) | `Intl` places and names the unit. `%` is formatted as `Intl`'s `percent` unit, not `style: "percent"`, which would multiply by 100. |
| Other units (JPH, working days…) | The number and the unit's symbol, placed the way the locale places "kg": `formatToParts` of 3 kg gives the order and the separator, so they match the units `Intl` formats on the same screen, whatever the engine's CLDR version |
| Types with whole-number values (Count) | No decimals, unless `numberConverter.decimals` is set |

- **The quantity's own unit is shown**, or the converter's `unit` if set. "PERCENTAGE" in the KPI inventory means the value is in Ratio's `%` unit; "WHOLE" is Count's whole-number values.
- **Which `Intl` unit a Unit matches:** its optional `intlUnitIdentifier`, else its `identifier` in kebab case (`kilometerPerHour` → `kilometer-per-hour`) if `Intl` supports it, and `percent` for `%`.
- **`revert()`** reads a number and, optionally, a unit, by symbol, name, or the way `Intl` writes it in the locale: "3 h" gives 3 hours, and "3" gives 3 in the converter's `unit`. The units it recognizes are `unit`, the possible units of `quantityType`, and `unitToStringConverter.units`. Without a unit in the text and no `unit` set, it throws. Empty text gives `null`.

**`NumberConverter`** (mod, `core/converter`) is fixed and made locale-aware:
- `decimals: 0` gives whole numbers. It used to give 2, because of `this.decimals || 2`.
- Numbers are written for `locale`, through `Intl.NumberFormat`, not always with "," and ".". `decimals` is the maximum number of decimals, and `forceDecimals` also makes it the minimum.
- `revert()` reads the locale's separators and digits, so "1,5" is 1.5 in German. It's strict: "12abc" throws. `allowFloat: false` refuses "1.9", where it used to read 1, and `allowNegative: false` is enforced.
- `CurrencyConverter` is unchanged. It still appends a symbol (`$`) to the number, and moving it to ISO codes is a separate change.

**Locale.** A converter's `locale` defaults to **`Locale.userLocale`**, read at each conversion, so it follows a change of user:
- `Locale.userLocales` defaults to `[Locale.systemLocale]`. When the logged-in user's `UserIdentity` has a `locale`, it becomes that locale followed by the system's (`Locale.localesForUserIdentity`). It goes back to the default on logout. Changes are announced, and the array is kept and its content replaced, so range-change listeners keep working.
- `Locale.userLocale` is its first entry.
- **On a worker**, which is stateless and serves many users, converters are given the locale carried by each operation, never the global.
- `Locale.systemLocale` now reads its numbering system from `resolvedOptions().numberingSystem`, where it read `.year`. `initWithIdentifier` now applies its options (calendar, numbering system…), which it used to ignore.
- **Not applied yet:** `DataService.userLocales` should default to `Locale.userLocales`, so the localized strings it fetches follow the user too (§ 6.10).

**Specs** follow `range-converter-spec.js` (Jasmine, run by `run.html` and `run-node.js`): `number-converter-spec.js`, `unit-to-string-converter-spec.js`, `quantity-to-string-converter-spec.js` and `core/locale-spec.js`. Every test sets its locale explicitly and runs in several locales (en-US, fr-FR, de-DE, ar-EG, tr-TR, ko-KR…). Expected strings are built with `Intl` inside the test, so they hold across CLDR versions. The tests for the default locale set `Locale.userLocales` and restore it afterwards. The existing `converter-spec.js` expects en-US output, so its number and currency converters are pinned to `locale = "en-US"`.

## 4. Worked example: LTCR

**Definition:**

- `identifier`: `lostTimeCaseRate`; `name`: Lost Time Case Rate
- `type`: *Ratio of sums*, whose formula is `$numerator.canonicalValue / $denominator.canonicalValue`
- `quantityType`: a rate of cases per time (Count¹ · Time⁻¹)
- `supportedUnits`: per 200,000 h (factor `1/720000000`), per 1,000,000 h (factor `1/3600000000`)
- `ownVariables`:
  - `lostTimeCases`: Count; no expression yet, entered until incident records are in the model
  - `hoursWorked`: Time, supported units h; expression reaching the subject's timesheets
- `variableMapping`: `numerator <- variableValues.lostTimeCases`, `denominator <- variableValues.hoursWorked`
- `performanceTarget`: e.g. 1.0 per 200,000 h
- `successCriteria`: `performance <= performanceTarget`
- `warningCriteria` (optional): e.g. `performance <= performanceTarget * 1.1`, missed by less than 10%
- Plant A's Safety Pillar lists LTCR on its board through a `PartyPerformanceIndicator`, with the default target and criteria

**Team A, June 2026:**

1. A user enters `lostTimeCases`: 2. `hoursWorked` resolves from Team A's June timesheets to 400,000 h. Both are stored in `variableValues`.
2. The mapping produces `{numerator: 2 cases, denominator: 400,000 h}`.
3. The formula divides the canonical values: 2 ÷ 1,440,000,000 s ≈ 1.39 × 10⁻⁹ cases/s. That's stored as `calculatedPerformance` and displayed as 1.0 per 200,000 h. With a target of 1.0 per 200,000 h, `isSuccessCriteriaMet` is `true`, so `isWarningCriteriaMet` is `false`.
4. A timesheet correction in July changes June's hours to 410,000 h. Team A's June measurement is recomputed: the snapshot is updated, and `calculatedPerformance` becomes 2 ÷ 410,000 × 200,000 ≈ 0.98 per 200,000 h. With 3 lost-time cases instead, it would be 1.5: the success criteria aren't met, and neither are the warning criteria (1.5 > 1.1), so the miss isn't a near miss.

**The Zone, June 2026:** `hoursWorked` is the same expression evaluated with the Zone as subject. It reaches all its Teams' timesheets, so no Team measurements are summed and nothing can be counted twice. `lostTimeCases` has no expression, so it must either be entered for the Zone or consolidated from the Teams' values (§ 6.3).

---

## 5. How we got here

This section records the alternatives considered and why they were set aside, so that the decisions above can be challenged on their merits.

### 5.1 Base measures are not indicators

- **Considered:** making Hours worked and Lost-time cases performance indicators of their own, with their own measurements. LTCR's variables would point to them (`sourcePerformanceIndicator`), and their values would be lists of those measurements.
- **Why not:** a performance indicator is the abstract LTCR. The measurement is what brings an indicator together with the values of its variables over a time range. A separate "Indicator" or "Measure" object for each base measure adds complexity without being reused anywhere. Where a notion *is* reused, such as hours worked, it should be a property of another object in the model (the timesheet), not a new kind of indicator.
- **What it removed:** `sourcePerformanceIndicator` on variables, the "Additive input" and "Level input" patterns, variables pointing to their own indicator, and the reserved `$value` parameter.
- **Superseded:** the earlier decision that variable values are lists of measurements. A variable's value is now one `Quantity` per measurement.

### 5.2 Reused base measures are reached, not duplicated

- **Problem:** hours worked is used by LTCR, DART and other safety rates. Stored in each measurement, Team A's June hours would be entered once per indicator, and the copies could differ.
- **Considered:** (a) accept the duplication and warn when copies differ; (b) reach the value from where it originates.
- **Decision: (b).** Team A's June hours come from Team A's timesheets, so the variable reaches them through an expression. That means more modeling work as indicators are added, since we have to decide where each notion lives. In return, user input and human error go down and accuracy goes up.

### 5.3 Where the formula's inputs live: the measurement

- **Considered:** writing the mapped values onto the pattern (`type.variableValues.numerator`) or onto the indicator definition.
- **Why not:** the pattern is shared by every indicator of that type (LTCR and DART), and the definition is shared by every subject and time range. Two calculations running at the same time, for Team A and Team B, would overwrite each other's values.
- **Decision:** the measurement is the only object that exists once per subject and measured time range, and it holds concrete values for each variable. So it's the source of the mapping.

### 5.4 Mapping, not binding

- **Considered:** a `VariableBinding` class, then bindings stored on the indicator in mod's serialization format.
- **Why not:**
  - A binding is reactive and observes its source. What's needed is evaluated once, on demand, like populating a model object from raw data.
  - A `bindings` block in an `.mjson` file would bind the indicator's own properties when seeds are loaded, which is a source of confusion.
- **Decision:** a `variableMapping` that maps the indicator's natural vocabulary to the generic vocabulary of its type.
- **Why formulas keep `$`:** in FRB, `$` reads parameters that are available independently of the source object, while mapping expressions follow the shape of the objects involved. Keeping the formula on `$numerator` lets a pattern's formula stay independent of the measurement's shape.

### 5.5 Two values rather than a value and its origin

- **Considered:** one `calculatedValue` plus a `calculatedValueOrigin` (`"entered"` or `"computed"`).
- **Decision:** two properties, `calculatedPerformance` (ours) and `providedPerformance` (external). This covers recalculation (only ours is recomputed) and consistency (the two can be compared), and both remain available for audit.
- **Naming:**
  - "provided" covers both a value typed in by a user and one imported from another system, which `userCalculatedValue` didn't;
  - `calculatedPerformance` now means only the Control Center's own result;
  - revision 4 replaced `Value` with `Performance` (`calculatedValue` → `calculatedPerformance`), in line with `performanceTarget`.

### 5.6 The subject is on the measurement, not on the indicator

- **Proposal 5:** a KPI *instance* (*Plant A scrap rate*) measured one organization through `measuredOrganization`, and held the measurements.
- **Why not anymore:** in this proposal the indicator is abstract, and the measurement holds `subject` directly. An indicator instance per organization would duplicate what the measurement already says, and wouldn't fit subjects that aren't organizations.
- **Decision:** `measuredOrganization` and `Organization.performanceIndicators` are removed. `Party.performanceIndicatorMeasurements` (the inverse of `subject`) replaces them. Which indicators an organization tracks stays `Organization.keyPerformanceIndicators`.

### 5.7 Formulas in canonical numbers

- **Considered:** formulas written over quantities, `$numerator / $denominator`, with FRB's operators calling the `Quantity` methods, as proposal 5 suggested.
- **Why not now:** FRB's operators work on numbers, and `Quantity` deliberately refuses to be used as a plain number, so `/` on two quantities fails.
- **Decision:** formulas divide `canonicalValue`s and produce a number in the canonical unit of the indicator's quantity type. The type checking moves to the validation rules (§ 3.8). Making FRB's operators delegate to `Quantity` remains possible later, and would let formulas be checked over vectors before any data exists.

### 5.8 Validation rules as expressions

- **Considered:** a `ValidationRule` subclass per check, implementing `evaluateRule` in JavaScript. That was the first implementation, for checks an FRB expression can't make on its own, such as whether an expression parses.
- **Why not:** rules hidden in code aren't visible in the model, can't be read or adjusted as data, and duplicate what mod's `ExpressionValidationRule` already does.
- **Decision:** every rule is an `ExpressionValidationRule` with a criteria, declared in the `.mjson`. The logic an expression can't express is a derived property of the class (`formulaSyntaxError`, `missingVariableMappingParameters`, `isProvidedPerformanceConsistent`…), which the criteria reads. That property is also reusable outside validation, e.g. to show a helpful message in an editor.

### 5.9 A boolean rather than a status

- **Considered:** a `status` with the values `"green"` and `"red"`.
- **Why not:** colors are presentation, and a two-valued string is a boolean in disguise.
- **Decision:** `isSuccessCriteriaMet`, with unset meaning unknown, named after the criteria it reports like `isWarningCriteriaMet`. A board derives its colors from the two.

### 5.10 Key performance indicators belong to parties

- **Proposal 5:** `OrganizationKeyPerformanceIndicator` linked an organization to an indicator, and `Organization.successCriteria` was a whitelist of criteria allowed on the board. A KPI listed by two organizations with incompatible whitelists was rejected (K2).
- **Why not:**
  - **The success criteria belong to the pairing.** The indicator provides defaults, and each party tracking it can set its own, together with its own target. A whitelist that only constrains a choice made elsewhere isn't needed.
  - **Any party can have a board,** not only organizations: a pillar, a team, a relationship.
- **Decision:** `PartyPerformanceIndicator`, reached through `Party.keyPerformanceIndicators`, with `performanceTarget`, `successCriteria` and `warningCriteria` overriding the indicator's. The whitelist and K2 are gone, and pillar prototypes no longer seed one.
- **Where it lives:** the performance classes are generic, so they're in mod: `PerformanceIndicator` and `PerformanceIndicatorVariable` in `mod/data/model`, and the classes tied to a party in `mod/data/model/party`, next to `Party`.

---

## 6. Open questions

### 6.1 Which value counts when both exist
Boards, targets, the criteria and the stored `isSuccessCriteriaMet` each need one figure. Current leaning: `providedPerformance` takes precedence, since it is typically the officially reported figure, with `calculatedPerformance` as the check. **Implemented provisionally** in `performance`, decision deferred.

### 6.2 Recalculating closed months
A timesheet correction made in March could change last year's LTCR. If `providedPerformance` takes precedence, this only matters when there is no provided value, but then a figure that was already reported would change without anyone noticing. Many reporting processes lock a month once it is closed. Should closed months be locked, flagged, or recomputed?

### 6.3 Additivity of variables
When a measurement is consolidated over sub-parties (Zone from Teams) or shorter time ranges (year to date from months), variables without an expression must be combined from finer values. Some can be summed (`lostTimeCases`, `leavers`), and some can't (`headcount` in Turnover rate, which needs an average or a value at a point in time). How should additivity be declared on a variable? And when a consolidated measurement has its own entered values, the finer values must not also be counted.

### 6.4 Timesheets
Not yet modeled. To be designed when the KPI catalog is final:
- where timesheets live: per person, per week?
- how a Team, Zone or Plant reaches its members' timesheets, and the inverse navigation needed to recompute (§ 3.7);
- how a week that spans two months is split.

### 6.5 The KPI catalog
The list of KPIs still needs confirmation. It determines which other parts of the model the variables need to reach (timesheets, incidents, etc.), and which patterns are needed.

### 6.6 Time range matching
For year-to-date and other consolidated measurements, does a measured time range select data by overlap (`overlaps`) or by exact equality (`==`)?

### 6.7 Storing subtypes
How subtypes are stored in PostgreSQL: one table, or one table per type.

### 6.8 Mapping implementation
- **Name:** `variableMapping` is proposed.
- **Reuse:** the `{"<-": expression}` rules resemble those of mod's data mappings (`ExpressionDataMapping` and its mapping rules). It needs checking whether those classes can be reused for evaluation and serialization. Today the measurement evaluates each rule with FRB's `evaluate`.
- **Combining quantities in a rule:** DART's numerator adds three counts. Whether FRB can call `Quantity.plus` (`a.plus(b)`), or the rule should produce a canonical number, is to be checked.
- **Expressions:** the mapping and variable expressions in this document are indicative. They will be adjusted during implementation.

### 6.9 Consistency tolerance *(tabled in revision 7)*
- **Tabled.** Once the Control Center calculates an indicator, there's no reason for users to keep providing it, so `calculatedPerformance` and `providedPerformance` are expected to be mutually exclusive. Comparing them is a one-off validation phase, which belongs outside the system now calculating it, to keep a healthy separation. The `providedPerformanceConsistent` rule and `isProvidedPerformanceConsistent` are removed; a comment in the measurement class keeps the idea.
- **The idea, if it's ever needed:** a relative tolerance, independent of display, comparing canonical values: $$|provided - calculated| \le tolerance \times |calculated|$$ With 0.5%, 0.998 against 1.00 is consistent, and 0.998 against 1.2 isn't. Whole-number types (Count) would use 0, and a calculated 0 would only match a provided 0.

### 6.10 Implementation gaps *(new)*
- **Fetching before validating:** the validation rules expect related objects to be fetched, as noted in mod's `ExpressionValidationRule`. Until that's solved generally, they pass when something is missing.
- **Warnings and saving:** whether `DataService` lets an object with only warnings be saved needs checking.
- **`variableValues` converter:** between the `jsonb` column and `Quantity` objects, still to write.
- **`Variable.name`:** existing `Variable` subclasses, such as business.mod's `PrintDocumentSourceCodeVariable`, may use `name` as a code name. They need checking before `name` changes meaning.
- **Validity time ranges on own declarations** (§ 8) aren't in the descriptors yet.
- **`DataService.userLocales`** should default to `Locale.userLocales` (§ 3.10). `data-service.js` hasn't been edited yet.
- **Where a rule's failure is attached:** `ExpressionValidationRule` finds the properties a criteria reads from its expression, keeping those that have a descriptor. Each criteria therefore reads the stored property it's about. Whether mod should let a rule declare its properties explicitly is worth raising.

### 6.11 Per-party targets and criteria *(new)*
- **Resolved in revision 3:** `successCriteria` lives on `PerformanceIndicator` (default) and `PartyPerformanceIndicator` (override), not on `Organization`; the result is `isSuccessCriteriaMet`; warning criteria are evaluated only when the target isn't reached.
- **To confirm:** `PartyPerformanceIndicator` also overrides `performanceTarget` and `warningCriteria`, by symmetry with `successCriteria` and because targets typically differ by plant. Proposal 5 had the same idea, with the target on a per-organization KPI instance.
- **Later:** the business workflow when warning criteria are met (who is notified, how).

### 6.12 Naming looked-up values *(resolved in revision 5)*
- **One name per value.** A value looked up from a more general object keeps its plain name, e.g. `performanceTarget`. Its getter returns the value stored in `_performanceTarget`, else the next object's, the way a JavaScript property falls back to its prototype. `ownX` stays for collections merged along the type chain (`ownVariables` / `variables`), as in mod's `ObjectDescriptor` (`ownPropertyDescriptors` / `propertyDescriptors`).
- **The choice between `calculatedPerformance` and `providedPerformance` is `performance`.**
- **Validation rules check what's stored on the object:** e.g. `!_performanceTarget || performanceTarget.quantityType == …`, so an inherited value is checked where it's stored. The criteria still read `performanceTarget`, which has a descriptor, so a failure is attached to it.
- **To fix in mod's `DataTrigger`:** it calls these accessors, and `_x` is also its private slot. But `_setValue` compares, and puts in its `ChangeEvent`, what the getter returns, not `_x`. Clearing an override reports the looked-up value as the new one, and setting an override equal to the looked-up value reports no change. Which value saving writes is still to be checked. A WARNING / TODO marks this in each class.
- **Not mod's `definition` binding:** for a descriptor with a `definition`, `DataTrigger` binds `x <- _x || (definition)`, which is this pattern declared in the descriptor. As it reads, the binding's result goes through the setter into `_x`, so after the first read the copy would stick. The performance classes use JavaScript accessors and no `definition`.
- **An override can't remove a value:** unset means "use the next one", so a party can't drop the indicator's warning criteria. That would need an explicit "none" value.
  Whether a "none" value is needed is left until we use it.
- **Batches 1–4 follow the same rule** (revision 6). A looked-up value is returned only if it's set; otherwise the object's own stored value is, e.g. its own empty list.
- **Lists and ranges need more from `DataTrigger`.** For a to-many or range property, `_getValue` first sets `_x` to an empty collection, then observes whatever the getter returns. So:
  - **An empty list or a Range with neither bound counts as unset**, and is looked up. To override with "unbounded", a role sets a begin, e.g. `Range(0, null)`.
  - **While a list is inherited, the trigger observes the next object's list as this object's**, and adding to it in place (`push`, `splice`, or mod's inverse bookkeeping) changes the next object's list. Code must assign a new list instead. This affects `rules` and `assigneeDescriptors`; `composition`, through `QuantityCompositionEntry.derivedType`; and `identityProviders`, through `IdentityProvider.ownerOrganization`. Each quantity value also observes its type's `composition`.
  - **The fix in `DataTrigger`** would be to observe and report `_x` when a class defines its own accessors. A WARNING / TODO marks this in each class.
- **`Organization.identityProviders` now means something different.** It's declared in mod, where it holds the organization's own providers. Reading it now also returns the parent's, up the parent chain (rule 4). Before an organization's own providers are fetched, the parent's are returned. mod's code that reads it hasn't been checked.

### 6.13 Relative time ranges *(new)*
Some indicators cover more than the reported month: Rolling 12 Month LTCR (the 12 months ending with it) and OAR (year to date). To be designed with the foundations they need (timesheets, cases).
- **The anchor is the reported month, not now.** If June's rolling LTCR were bound to now, recalculating it in September (§ 3.7) would make it cover October to September. Now (mod's `Date.date`) decides which month is current, e.g. on a board or when creating measurements, and lets tests run in a simulated past.
- **Arithmetic:** `CalendarDate` (ical.js `ICAL.Time`) adjusts by months with year rollover (`calendarDateByAdjustingComponentValues`). `ICAL.Duration` has no months or years, so the indicator would store the offset as component values (e.g. -12 months), or as "start of year".
- **Time zones:** a plant's month runs from midnight to midnight in its own time zone. `CalendarDate` bounds carry it; where a party's time zone comes from is to be decided.

---

### 6.14 Display *(new in revision 7)*
- **`Unit.intlUnitIdentifier`** is read by the converter but isn't declared in `unit.mjson`. It's only needed when a unit's `identifier` doesn't match `Intl`'s name. Declare it once a seeded unit needs it.
- **Unit names:** units `Intl` formats get localized names (`unitDisplay: "long"`). Our own units only have a symbol and a singular `name`, so long names need plural forms in the model.
- **`CurrencyConverter`** still takes a symbol (`$`) and appends it. Moving it to ISO codes and `Intl` would change its output, so it's left for a separate change.

## 7. Changes from proposal 5

| Area | Proposal 5 / earlier discussion | Proposal 6 |
| --- | --- | --- |
| Base measures | Indicators of their own, referenced by variables | Variables of the indicator; values are `Quantity` |
| Variable values | Lists of measurements of other indicators | One `Quantity` per variable, stored in `variableValues` |
| Reused inputs | Entered per indicator | Reached through `valueExpression` from their source (e.g. timesheets) |
| Variables | — | `PerformanceIndicatorVariable` extends mod's `Variable`, which gains `identifier` |
| Patterns | Formula patterns | Used as the `type` of indicators, with a `variableMapping` |
| Formulas | Over quantities | Over canonical numbers (§ 5.7) |
| Measured party | `PerformanceIndicator.measuredOrganization` (K1) | `PartyPerformanceIndicatorMeasurement.subject` (§ 5.6) |
| Measurement class | `PerformanceIndicatorMeasurement` | `PartyPerformanceIndicatorMeasurement` |
| Result | `value`, `source` | `calculatedPerformance` and `providedPerformance` |
| Target and condition | `target`, `greenCondition` | `performanceTarget`, `successCriteria`, optional `warningCriteria`, each overridable per party |
| A party's KPIs | `OrganizationKeyPerformanceIndicator`, `Organization.keyPerformanceIndicators` | `PartyPerformanceIndicator`, `Party.keyPerformanceIndicators` (§ 5.10) |
| Success criteria whitelist | `Organization.successCriteria`, seeded by pillar prototypes; K2 | Removed |
| Green or not | Derived, not stored | `isSuccessCriteriaMet` and `isWarningCriteriaMet` stored, for SQL queries |
| Location | business.mod | mod (§ 9) |
| Validation rules | No severity | `error` or `warning` (new on mod's `ValidationRule`); all `ExpressionValidationRule`s with criteria |
| Recalculation | — | Triggered by changes to an expression's sources; inputs snapshotted |

Changes to proposal 5's quantity sections, made while implementing them:
- **Ratio** is seeded with the composition Count¹ · Count⁻¹, which makes it the zero vector without a special flag.
- **`Quantity` and `Unit` gain `identifier`**, so code and seeds can refer to them by a stable name.
- **The canonical unit** of a combination of base types is the unit whose conversion factor is 1.
- **Conversion factors** are stored as exact decimals or fractions in text, e.g. `"0.0254"` or `"1000/3600"`.
- **`possibleUnits` becomes `ownPossibleUnits`**, what a type declares; `possibleUnits` is now the merge along the type chain (formerly `effectivePossibleUnits`). `composition` returns a type's own entries, else its type's (formerly `effectiveComposition`).
- **`Party.relationshipRoles` becomes `ownRelationshipRoles`**, the inverse of `RelationshipRole.party`; `relationshipRoles` is now the merge along the type chain (formerly `effectiveRelationshipRoles`). `RelationshipRole`'s five `effectiveX` getters, `DisplayFormat`'s two and `Organization.effectiveIdentityProviders` are replaced by the plain properties (§ 6.12).

---
- **`displayFormat` is dropped** (revision 7). Proposal 5 kept it on the indicator; display is now a converter's job (§ 3.10).

## 8. Carried over from earlier discussion

Decided after proposal 5 and still valid. They aren't restated in full here:

- The measurement holds `subject` and `performanceIndicator` directly, with the uniqueness constraint in § 3.5.
- Own declarations (`ownX`) carry validity time ranges (not yet in the descriptors, § 6.10).
- `performanceTarget` and the result of the criteria (`isSuccessCriteriaMet`, `isWarningCriteriaMet`) are stored on the measurement.
- Validation rules have a severity (error or warning).
- `supportedUnits` restricts the units an indicator or variable accepts.

---

## 9. Implementation

Descriptors (`.mjson`) and classes (`.js`) generated from this document and proposal 5:

| Class | Module | Path |
| --- | --- | --- |
| `Variable` (updated) | mod | `data/model/variable` |
| `ValidationRule`, `ValidationError` (severity) | mod | `core/meta/validation-rule`, `core/error/validation-error` |
| `ExpressionValidationRule` (TODO: explicit validation properties) | mod | `core/meta/expression-validation-rule` |
| `Quantity`, `QuantityCompositionEntry`, `Unit`, `UnitCompositionEntry` | mod | `data/model/…` |
| `NumberConverter` (fixed, locale-aware) | mod | `core/converter/number-converter` |
| `Locale` (`userLocales`, `userLocale`, two fixes) | mod | `core/locale` |
| `UnitToStringConverter`, `QuantityToStringConverter` | mod | `data/converter/…` |
| Specs (and a patch to `converter-spec.js`) | mod | `test/spec/converter/…`, `test/spec/core/locale-spec.js` |
| `PerformanceIndicator` | mod | `data/model/performance-indicator` |
| `PerformanceIndicatorVariable` | mod | `data/model/performance-indicator-variable` |
| Syntax-tree helpers for the rules of § 3.8 | mod | `data/model/performance-indicator-expressions.js` |
| `Party` (`keyPerformanceIndicators`, `performanceIndicatorMeasurements`) | mod | `data/model/party/party` |
| `PartyPerformanceIndicator` | mod | `data/model/party/party-performance-indicator` (+ `.sql`) |
| `PartyPerformanceIndicatorMeasurement` | mod | `data/model/party/party-performance-indicator-measurement` (+ `.sql`) |

Not yet written: seeds (quantity types, units, the *Ratio of sums* pattern, LTCR), the `variableValues` converter, and recalculation on change.
