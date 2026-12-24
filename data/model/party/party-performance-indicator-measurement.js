const { Montage } = require("core/core");
const { DataObject } = require("../data-object");
const { Quantity } = require("../quantity");
const { OrderDirection } = require("../order-rule");
const evaluate = require("core/frb/evaluate");

/**
 * Largest relative difference between a performance and its target that is
 * only floating-point rounding. Rounding differences are around 1e-16, so
 * 1e-12 leaves a wide margin and stays far below any real difference.
 * @type {number}
 */
const ROUNDING_TOLERANCE = 1e-12;

/**
 * True when two numbers differ by no more than floating-point rounding.
 * False when either is undefined.
 * @param {number|undefined} aNumber
 * @param {number|undefined} anotherNumber
 * @returns {boolean}
 */
function isEqualWithinRounding(aNumber, anotherNumber) {
    return Math.abs(aNumber - anotherNumber) <= ROUNDING_TOLERANCE * Math.max(Math.abs(aNumber), Math.abs(anotherNumber));
}

/**
 * A performance indicator's results for one subject over one time range,
 * its measuredTimeRange (e.g. June 2026).
 *
 * Calculating (proposal 6, § 3.5):
 * 1. resolveVariableValues(): variables with a valueExpression are evaluated with
 *    this measurement as source; entered ones are kept. Results are snapshotted
 *    in variableValues.
 * 2. parameters(): the indicator's variableMapping, evaluated with this
 *    measurement as source, builds the parameters object ($) of the formula.
 *    Without a mapping (the indicator has its own formula), variableValues are
 *    the parameters.
 * 3. The formula is evaluated with those parameters. A plain number is taken in
 *    the canonical unit of the indicator's quantity type, then converted to the
 *    unit performance is reported in (see _inPerformanceUnit).
 * 4. calculatedPerformance is stored, then evaluateCriteria() stores
 *    isSuccessCriteriaMet and isWarningCriteriaMet.
 *
 * Reading performanceTarget, successCriteria or warningCriteria returns the
 * value from the most specific object that has one: this measurement (target only), the subject's
 * PartyPerformanceIndicator, the indicator and its type chain.
 * providedPerformance is never modified here.
 *
 * Performance values: for an indicator with a performanceValueDescriptor
 * (e.g. Top 5 EOL Concerns), the performance is a ranked list of {value, quantity}
 * entries instead of one quantity: providedPerformanceValues, calculatedPerformanceValues,
 * and performanceValues for the one that applies. rankPerformanceValues() orders and
 * trims them with the indicator's order rule and cardinality range.
 * TODO: calculating them (a DataQuery built from the indicator's
 * performanceValueDescriptor and performanceValueConstraint, the subject and the
 * measuredTimeRange) isn't implemented: calculate() only computes quantities.
 *
 * @class PartyPerformanceIndicatorMeasurement
 * @extends DataObject
 */
class PartyPerformanceIndicatorMeasurement extends DataObject {
    static {
        Montage.defineProperties(this.prototype, {
            /** @type {PerformanceIndicator} */
            performanceIndicator: { value: undefined },
            /** @type {Party} */
            subject: { value: undefined },
            /** @type {Range<Date>} */
            measuredTimeRange: { value: undefined },
            /** @type {Object<string, Quantity>} keyed by variable identifier */
            variableValues: { value: undefined },
            /** @type {Quantity} ours */
            calculatedPerformance: { value: undefined },
            /** @type {Quantity} entered or imported */
            providedPerformance: { value: undefined },
            /** @type {Array<{value: Object, quantity: Quantity}>} ours, ranked */
            calculatedPerformanceValues: { value: undefined },
            /** @type {Array<{value: Object, quantity: Quantity}>} entered or imported */
            providedPerformanceValues: { value: undefined },
            /** @type {boolean|undefined} undefined = unknown */
            isSuccessCriteriaMet: { value: undefined },
            /** @type {boolean|undefined} evaluated only when the success criteria aren't met */
            isWarningCriteriaMet: { value: undefined },
            /** @type {string} */
            comment: { value: undefined },
        });
    }

    /**
     * The performance boards show and the criteria are evaluated with.
     *
     * PROVISIONAL (open question 6.1): providedPerformance takes precedence when set.
     * Kept in this one getter so the decision can change in one place.
     * @type {Quantity|undefined}
     */
    get performance() {
        return this.providedPerformance || this.calculatedPerformance;
    }

    /**
     * Same precedence as performance, for an indicator with a
     * performanceValueDescriptor. An empty provided array (none) still wins.
     * @type {Array<{value: Object, quantity: Quantity}>|undefined}
     */
    get performanceValues() {
        const provided = this.providedPerformanceValues;
        return provided !== undefined && provided !== null ? provided : this.calculatedPerformanceValues;
    }

    /**
     * Entries ordered by the indicator's performanceValueOrderRule, then cut to
     * its maximum count. Doesn't modify the array passed.
     *
     * Compares OrderDirection.Descending itself: Array's sortedArrayWithOrderRules
     * (order-rule.js) only reverses for the legacy DESCENDING object.
     * @param {Array<{value: Object, quantity: Quantity}>} entries
     * @returns {Array<{value: Object, quantity: Quantity}>}
     */
    rankPerformanceValues(entries) {
        const indicator = this.performanceIndicator;
        let ranked = Array.from(entries || []);
        const rule = indicator && indicator.performanceValueOrderRule;
        if (rule && rule.expression) {
            const isDescending = rule.order === OrderDirection.Descending || !!(rule.order && rule.order.name === "Descending");
            const keyed = ranked.map((entry) => [evaluate(rule.expression, entry), entry]);
            keyed.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0) * (isDescending ? -1 : 1));
            ranked = keyed.map(([, entry]) => entry);
        }
        const maximum = indicator ? indicator.performanceValueMaximumCount : Infinity;
        return maximum === Infinity ? ranked : ranked.slice(0, maximum);
    }

    /**
     * The subject's PartyPerformanceIndicator for this indicator, if the subject
     * lists it (descriptor "definition").
     * @type {PartyPerformanceIndicator|undefined}
     */
    get partyPerformanceIndicator() {
        const listings = (this.subject && this.subject.keyPerformanceIndicators) || [];
        return listings.find((listing) => listing.performanceIndicator === this.performanceIndicator);
    }

    /*
     * WARNING: each accessor below stores its value in _x, the private slot
     * mod's DataTrigger also uses for x, and the trigger calls these accessors.
     * But the trigger compares, and puts in its ChangeEvent, what the getter
     * returns, not _x (DataTrigger._setValue):
     * - clearing an override (x = null) reports the looked-up value as the new one;
     * - setting an override equal to the looked-up value reports no change.
     * TODO: have DataTrigger compare and report the stored value (_x) when a
     * class defines its own accessors, and check which value saving writes
     * (proposal 6, § 6.12). Until then, a looked-up value could be saved as if
     * it were this object's own, which would stop it following later changes.
     */

    /**
     * This measurement's performance target (_performanceTarget), else the
     * PartyPerformanceIndicator's, else the indicator's.
     * @type {Quantity|undefined}
     */
    get performanceTarget() {
        if (this._performanceTarget !== undefined && this._performanceTarget !== null) return this._performanceTarget;
        const listing = this.partyPerformanceIndicator;
        if (listing) return listing.performanceTarget;
        return this.performanceIndicator ? this.performanceIndicator.performanceTarget : undefined;
    }
    set performanceTarget(value) {
        this._performanceTarget = value;
    }

    /**
     * The PartyPerformanceIndicator's success criteria, else the indicator's.
     * A measurement has none of its own.
     * @type {Criteria|undefined}
     */
    get successCriteria() {
        const listing = this.partyPerformanceIndicator;
        if (listing) return listing.successCriteria;
        return this.performanceIndicator ? this.performanceIndicator.successCriteria : undefined;
    }

    /**
     * The PartyPerformanceIndicator's warning criteria, else the indicator's.
     * A measurement has none of its own.
     * @type {Criteria|undefined}
     */
    get warningCriteria() {
        const listing = this.partyPerformanceIndicator;
        if (listing) return listing.warningCriteria;
        return this.performanceIndicator ? this.performanceIndicator.warningCriteria : undefined;
    }

    /**
     * Step 1: evaluates the variables reached from the model and snapshots
     * their values; keeps entered ones.
     * @returns {Object<string, Quantity>}
     */
    resolveVariableValues() {
        const values = Object.assign({}, this.variableValues);
        for (const variable of this.performanceIndicator.variables) {
            if (variable.isEntered) continue;
            let value = evaluate(variable.valueExpression, this);
            if (typeof value === "number") {
                value = Quantity.withValueUnitAndType(value, variable.defaultUnit, variable.quantityType);
            }
            if (value === undefined || value === null) delete values[variable.identifier];
            else values[variable.identifier] = value;
        }
        this.variableValues = values;
        return values;
    }

    /**
     * Step 2: the formula's parameters.
     * @returns {Object}
     */
    parameters() {
        const indicator = this.performanceIndicator;
        // An indicator with its own formula has no mapping: its variableValues are the parameters.
        const mapping = indicator.formulaOwner === indicator ? undefined : indicator.variableMapping;
        if (!mapping) return Object.assign({}, this.variableValues);
        const parameters = {};
        for (const name of Object.keys(mapping)) {
            const rule = mapping[name];
            const expression = typeof rule === "string" ? rule : rule["<-"];
            parameters[name] = evaluate(expression, this);
        }
        return parameters;
    }

    /**
     * Steps 1 to 4.
     * @returns {Quantity|undefined} the calculatedPerformance
     */
    calculate() {
        const indicator = this.performanceIndicator;
        const formula = indicator && indicator.formula;
        if (!formula) return this.calculatedPerformance;

        this.resolveVariableValues();
        const parameters = this.parameters();
        let result = evaluate(formula, this, parameters);

        const quantityType = indicator.quantityType;
        if (typeof result === "number" && Number.isFinite(result)) {
            result = Quantity.withValueUnitAndType(result, quantityType && quantityType.canonicalUnit, quantityType);
        } else if (result instanceof Quantity) {
            result = result.materialize(quantityType);
        } else {
            result = undefined; // e.g. division by zero, missing inputs
        }
        result = this._inPerformanceUnit(result);

        this.calculatedPerformance = result;
        this.evaluateCriteria();
        return result;
    }

    /**
     * Evaluates the success criteria with `performance` and `performanceTarget`,
     * in canonical units (money: in their currency).
     * Criteria can read them as `performance` or `$performance`, `performanceTarget` or
     * `$performanceTarget`.
     *
     * A calculated performance can equal its target and still differ in the last
     * decimal (22.222222222222225 vs 22.22222222222222). When the two differ by no
     * more than rounding, the criteria get the target's value for both, so that
     * ==, <=, >=, < and > all give the right answer. Only the target itself is
     * covered: a limit calculated in the criteria (performanceTarget * 1.1) isn't.
     *
     * Money has no canonical value, because currencies have no fixed conversion.
     * As in Quantity.compare(), plain values are used when both are in the same
     * currency. In different currencies, they can't be compared.
     *
     * - isSuccessCriteriaMet: unset (unknown) when an input is missing, or when the
     *   performance and its target can't be compared.
     * - isWarningCriteriaMet: a warning only makes sense when the target isn't
     *   reached, so the warning criteria are evaluated only when the success
     *   criteria aren't met; false when they are; unset when there are no
     *   warning criteria or the success result is unknown. What happens when
     *   it's true (a notification...) is a business workflow, outside this model.
     */
    evaluateCriteria() {
        const performance = this.performance;
        const target = this.performanceTarget;
        let scope;
        if (performance && target) {
            let performanceValue = performance.canonicalValue;
            let targetValue = target.canonicalValue;
            if ((performanceValue === undefined || targetValue === undefined) && performance.unit === target.unit) {
                performanceValue = performance.value;
                targetValue = target.value;
            }
            if (Number.isFinite(performanceValue) && Number.isFinite(targetValue)) {
                scope = {
                    performance: isEqualWithinRounding(performanceValue, targetValue) ? targetValue : performanceValue,
                    performanceTarget: targetValue
                };
            }
        }
        const evaluateCriteria = (criteria) =>
            scope && criteria && criteria.expression ? !!evaluate(criteria.expression, scope, scope) : undefined;

        const isSuccessCriteriaMet = evaluateCriteria(this.successCriteria);
        const warningCriteria = this.warningCriteria;
        let isWarningCriteriaMet;
        if (warningCriteria && isSuccessCriteriaMet === true) isWarningCriteriaMet = false;
        else if (warningCriteria && isSuccessCriteriaMet === false) isWarningCriteriaMet = evaluateCriteria(warningCriteria);

        this.isSuccessCriteriaMet = isSuccessCriteriaMet;
        this.isWarningCriteriaMet = isWarningCriteriaMet;
    }

    /* ------------------------------------------------------------------ */
    /* Read by the validation rules' criteria                              */
    /* ------------------------------------------------------------------ */

    /*
     * WARNING: ExpressionValidationRule attaches a failure to the properties its
     * criteria reads that have a property descriptor (_findValidationProperties).
     * The derived properties below have none, so each criteria also reads the
     * stored property the rule is about, e.g. "!formula || formulaSyntaxError == null".
     * TODO: once a rule can name its validation properties explicitly in mod,
     * declare them on the rules and simplify the criteria.
     */

    /**
     * Identifiers in variableValues that are unknown, of another quantity type,
     * or in an unsupported unit.
     * @type {string[]}
     */
    get invalidVariableValueIdentifiers() {
        const indicator = this.performanceIndicator;
        if (!indicator) return [];
        return Object.entries(this.variableValues || {})
            .filter(([identifier, value]) => {
                const variable = indicator.variableWithIdentifier(identifier);
                if (!variable) return true;
                if (!value) return false;
                if (variable.quantityType && value.quantityType && value.quantityType !== variable.quantityType) return true;
                const units = variable.supportedUnits;
                return !!(value.unit && units.length && !units.includes(value.unit));
            })
            .map(([identifier]) => identifier);
    }

    /** @type {number[]} indexes of calculatedPerformanceValues entries that don't fit the indicator */
    get invalidCalculatedPerformanceValueIndexes() {
        return this._invalidPerformanceValueIndexes(this.calculatedPerformanceValues);
    }

    /** @type {number[]} indexes of providedPerformanceValues entries that don't fit the indicator */
    get invalidProvidedPerformanceValueIndexes() {
        return this._invalidPerformanceValueIndexes(this.providedPerformanceValues);
    }

    /** @type {boolean} within the indicator's cardinality range */
    get calculatedPerformanceValueCountAllowed() {
        return this._performanceValueCountAllowed(this.calculatedPerformanceValues);
    }

    /** @type {boolean} within the indicator's cardinality range */
    get providedPerformanceValueCountAllowed() {
        return this._performanceValueCountAllowed(this.providedPerformanceValues);
    }

    /**
     * An entry doesn't fit when the indicator has no performanceValueDescriptor,
     * the value is missing or of another descriptor, the value doesn't satisfy
     * performanceValueConstraint (evaluated with the value as source and the
     * constraint's parameters), or, when the indicator has a quantityType, the
     * quantity is missing, of another quantity type, or in an unsupported unit.
     * @private
     * @param {Array<{value: Object, quantity: Quantity}>|undefined} entries
     * @returns {number[]}
     */
    _invalidPerformanceValueIndexes(entries) {
        const indicator = this.performanceIndicator;
        if (!indicator || !entries) return [];
        const descriptor = indicator.performanceValueDescriptor;
        const constraint = indicator.performanceValueConstraint;
        const quantityType = indicator.quantityType;
        const units = indicator.supportedUnits;
        const invalid = [];
        entries.forEach((entry, index) => {
            const value = entry && entry.value;
            let isValid = !!(descriptor && value);
            if (isValid && value.objectDescriptor && value.objectDescriptor !== descriptor) isValid = false;
            if (isValid && constraint && constraint.expression) {
                isValid = !!evaluate(constraint.expression, value, constraint.parameters);
            }
            if (isValid && quantityType) {
                const quantity = entry.quantity;
                if (!quantity || (quantity.quantityType && quantity.quantityType !== quantityType)) isValid = false;
                else if (quantity.unit && units.length && !units.includes(quantity.unit)) isValid = false;
            }
            if (!isValid) invalid.push(index);
        });
        return invalid;
    }

    /**
     * @private
     * @param {Array|undefined} entries
     * @returns {boolean}
     */
    _performanceValueCountAllowed(entries) {
        const indicator = this.performanceIndicator;
        if (!indicator || !entries) return true;
        return entries.length >= indicator.performanceValueMinimumCount && entries.length <= indicator.performanceValueMaximumCount;
    }

    /**
     * The calculated performance in the unit performance is reported in, so a
     * QuantityToStringConverter shows it as is: the performance target's unit
     * if there's a target, else the indicator's first supported unit. E.g. LTCR is
     * stored as 1.0 per 200,000 h, not 1.39e-9 cases/s. Criteria still compare
     * canonical values, so the unit doesn't change their results.
     * @private
     * @param {Quantity|undefined} quantity
     * @returns {Quantity|undefined}
     */
    _inPerformanceUnit(quantity) {
        if (!quantity) return quantity;
        const target = this.performanceTarget;
        const indicator = this.performanceIndicator;
        const units = indicator ? indicator.supportedUnits : [];
        const unit = (target && target.unit) || units[0];
        if (!unit || unit === quantity.unit) return quantity;
        try {
            return quantity.to(unit);
        } catch (error) {
            return quantity; // incompatible units: reported by the quantity type rules
        }
    }

    /*
     * TABLED (proposal 6, § 6.9): comparing providedPerformance with calculatedPerformance.
     *
     * Once the Control Center calculates an indicator, nobody needs to keep
     * providing it, so the two are expected to be mutually exclusive. Checking
     * that they match is a one-off validation phase, best done outside the system
     * that now calculates it. The rule and its derived property were removed.
     *
     * If it's ever needed, the idea was a relative tolerance, independent of any
     * display setting:
     *
     *     |provided - calculated| <= tolerance * |calculated|
     *
     * compared in canonical units (canonicalValue), e.g. with a tolerance of 0.5%,
     * 0.998 vs 1.00 is consistent and 0.998 vs 1.2 isn't. Types with whole-number
     * values (Count) would use a tolerance of 0, and a calculated value of 0 would
     * only match a provided 0.
     */
}

exports.PartyPerformanceIndicatorMeasurement = PartyPerformanceIndicatorMeasurement;
