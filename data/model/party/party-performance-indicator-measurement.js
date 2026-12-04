const { Montage } = require("core/core");
const { DataObject } = require("../data-object");
const { Quantity } = require("../quantity");
const evaluate = require("core/frb/evaluate");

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
     * in canonical units.
     * Criteria can read them as `performance` or `$performance`, `performanceTarget` or
     * `$performanceTarget`.
     *
     * - isSuccessCriteriaMet: unset (unknown) when an input is missing.
     * - isWarningCriteriaMet: a warning only makes sense when the target isn't
     *   reached, so the warning criteria are evaluated only when the success
     *   criteria aren't met; false when they are; unset when there are no
     *   warning criteria or the success result is unknown. What happens when
     *   it's true (a notification...) is a business workflow, outside this model.
     */
    evaluateCriteria() {
        const performance = this.performance;
        const target = this.performanceTarget;
        const scope = performance && target
            ? { performance: performance.canonicalValue, performanceTarget: target.canonicalValue }
            : undefined;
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
