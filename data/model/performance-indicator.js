const { Montage } = require("core/core");
const { DataObject } = require("./data-object");
const { Range } = require("core/range");
const {
    syntaxError,
    syntaxOrUndefined,
    mappingExpression,
    variableReferences,
    parameterReferences,
    additiveGroups,
} = require("./performance-indicator-expressions");

/**
 * Default performanceValueCardinalityRange: exactly one value. Shared: don't modify it.
 * @type {Range}
 */
const ONE_VALUE = new Range(1, 1);

/**
 * An abstract performance indicator definition, e.g. Lost Time Case Rate.
 *
 * Patterns (e.g. "Ratio of sums") are performance indicators used as types.
 * An indicator inherits its type's formula; its variableMapping maps its own
 * variables (lostTimeCases) to the type's (numerator). Values for one party and
 * one time range are PartyPerformanceIndicatorMeasurements. A party tracks it
 * through a PartyPerformanceIndicator, which can override its performance
 * target, success criteria and warning criteria.
 *
 * Its performance is one quantity of quantityType, unless it has a
 * performanceValueDescriptor: its values are then objects of that kind, e.g.
 * Issues for Top 5 EOL Concerns, each with a quantity of quantityType (its
 * number of occurrences). performanceValueConstraint, performanceValueCardinalityRange
 * and performanceValueOrderRule say which objects, how many, and in which order.
 * A measurement holds them in its performanceValues.
 *
 * Naming: for collections merged along the type chain, ownX is what the
 * indicator declares and x is the merge (ownVariables / variables). A single
 * value has one name: x returns the value stored on this indicator (_x), else
 * its type's, the way a JavaScript property falls back to its prototype.
 *
 * The validation rules are ExpressionValidationRules declared in the .mjson.
 * Their criteria read the derived properties in the last section below.
 *
 * @class PerformanceIndicator
 * @extends DataObject
 */
class PerformanceIndicator extends DataObject {
    static {
        Montage.defineProperties(this.prototype, {
            /** @type {string} */
            name: { value: undefined },
            /** @type {PerformanceIndicator} the pattern */
            type: { value: undefined },
            /** @type {Unit[]} */
            ownSupportedUnits: { value: undefined },
            /** @type {PerformanceIndicatorVariable[]} */
            ownVariables: { value: undefined },
            /** @type {Object<string, {"<-": string}>} */
            variableMapping: { value: undefined },
            /** @type {PartyPerformanceIndicator[]} */
            partyPerformanceIndicators: { value: undefined },
            /** @type {PartyPerformanceIndicatorMeasurement[]} */
            measurements: { value: undefined },
        });
    }

    /**
     * First value set along the type chain, starting with this indicator.
     * @private
     */
    _closestAlongTypeChain(propertyName, isSet = (value) => value !== undefined && value !== null) {
        let current = this;
        while (current) {
            const value = current[propertyName];
            if (isSet(value)) return value;
            current = current.type;
        }
        return undefined;
    }

    /**
     * The value stored on this indicator (_name), else its type's.
     * @private
     */
    _ownOrType(propertyName) {
        const own = this["_" + propertyName];
        if (own !== undefined && own !== null) return own;
        return this.type ? this.type[propertyName] : undefined;
    }

    /* ------------------------------------------------------------------ */
    /* This indicator's value, else its type's                             */
    /* ------------------------------------------------------------------ */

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

    /** @type {Quantity} a quantity type */
    get quantityType() {
        return this._ownOrType("quantityType");
    }
    set quantityType(value) {
        this._quantityType = value;
    }

    /**
     * The kind of object performance values are. Unset: one quantity.
     * @type {ObjectDescriptor}
     */
    get performanceValueDescriptor() {
        return this._ownOrType("performanceValueDescriptor");
    }
    set performanceValueDescriptor(value) {
        this._performanceValueDescriptor = value;
    }

    /** @type {Criteria} evaluated with each performance value as source */
    get performanceValueConstraint() {
        return this._ownOrType("performanceValueConstraint");
    }
    set performanceValueConstraint(value) {
        this._performanceValueConstraint = value;
    }

    /**
     * How many performance values a measurement has. Unset along the whole
     * type chain: [1,1].
     * @type {Range<number>}
     */
    get performanceValueCardinalityRange() {
        const value = this._ownOrType("performanceValueCardinalityRange");
        return value === undefined || value === null ? ONE_VALUE : value;
    }
    set performanceValueCardinalityRange(value) {
        this._performanceValueCardinalityRange = value;
    }

    /** @type {OrderRule} evaluated on each {value, quantity} entry */
    get performanceValueOrderRule() {
        return this._ownOrType("performanceValueOrderRule");
    }
    set performanceValueOrderRule(value) {
        this._performanceValueOrderRule = value;
    }

    /** @type {string} FRB, evaluated with parameters ($) */
    get formula() {
        return this._ownOrType("formula");
    }
    set formula(value) {
        this._formula = value;
    }

    /** @type {Quantity} default performance target */
    get performanceTarget() {
        return this._ownOrType("performanceTarget");
    }
    set performanceTarget(value) {
        this._performanceTarget = value;
    }

    /** @type {Criteria} default: the performance target is reached */
    get successCriteria() {
        return this._ownOrType("successCriteria");
    }
    set successCriteria(value) {
        this._successCriteria = value;
    }

    /** @type {Criteria} optional default, evaluated when the success criteria aren't met */
    get warningCriteria() {
        return this._ownOrType("warningCriteria");
    }
    set warningCriteria(value) {
        this._warningCriteria = value;
    }

    /* ------------------------------------------------------------------ */
    /* Through the type chain                                              */
    /* ------------------------------------------------------------------ */

    /**
     * ownSupportedUnits along the type chain, then the quantity type's possible units.
     * @type {Unit[]}
     */
    get supportedUnits() {
        const own = this._closestAlongTypeChain("ownSupportedUnits", (value) => Array.isArray(value) && value.length > 0);
        if (own) return own;
        const quantityType = this.quantityType;
        return quantityType ? quantityType.possibleUnits : [];
    }

    /**
     * ownVariables merged along the type chain, keyed by identifier.
     * The closest declaration wins.
     * @type {PerformanceIndicatorVariable[]}
     */
    get variables() {
        const byIdentifier = new Map();
        let current = this;
        while (current) {
            for (const variable of current.ownVariables || []) {
                if (!byIdentifier.has(variable.identifier)) byIdentifier.set(variable.identifier, variable);
            }
            current = current.type;
        }
        return Array.from(byIdentifier.values());
    }

    /**
     * @param {string} identifier
     * @returns {PerformanceIndicatorVariable|undefined}
     */
    variableWithIdentifier(identifier) {
        return this.variables.find((variable) => variable.identifier === identifier);
    }

    /**
     * Fewest performance values a measurement can have, whatever the range's
     * bounds: PostgreSQL turns [0,5] into [0,6).
     * @type {number}
     */
    get performanceValueMinimumCount() {
        const range = this.performanceValueCardinalityRange;
        const begin = range.begin;
        if (begin === undefined || begin === null || begin === -Infinity) return 0;
        return range.bounds && range.bounds[0] === "(" ? begin + 1 : begin;
    }

    /**
     * Most performance values a measurement can have; Infinity when the range has no end.
     * @type {number}
     */
    get performanceValueMaximumCount() {
        const range = this.performanceValueCardinalityRange;
        const end = range.end;
        if (end === undefined || end === null || end === Infinity) return Infinity;
        return range.bounds && range.bounds[1] === ")" ? end - 1 : end;
    }

    /**
     * The indicator that holds the formula: this one, or the closest type.
     * @type {PerformanceIndicator|undefined}
     */
    get formulaOwner() {
        let current = this;
        while (current) {
            if (current._formula) return current; // own formula
            current = current.type;
        }
        return undefined;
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

    /** @type {string|null} */
    get formulaSyntaxError() {
        return this._formula ? syntaxError(this._formula) : null; // own formula only
    }

    /** @type {string[]} "<parameter>: <error>" */
    get variableMappingSyntaxErrors() {
        return Object.entries(this.variableMapping || {})
            .map(([name, rule]) => [name, syntaxError(mappingExpression(rule))])
            .filter(([, error]) => error)
            .map(([name, error]) => `${name}: ${error}`);
    }

    /**
     * Parameters ($name) the type's formula reads. Empty when this indicator
     * has its own formula, or no formula is found.
     * @type {string[]}
     */
    get formulaParameters() {
        const owner = this.formulaOwner;
        if (!owner || owner === this) return [];
        const syntax = syntaxOrUndefined(owner.formula);
        return syntax ? [...parameterReferences(syntax)] : [];
    }

    /** @type {string[]} parameters of the type's formula no mapping rule targets */
    get missingVariableMappingParameters() {
        const mapped = Object.keys(this.variableMapping || {});
        return this.formulaParameters.filter((name) => !mapped.includes(name));
    }

    /** @type {string[]} mapping rules for parameters the formula doesn't read */
    get unusedVariableMappingParameters() {
        const owner = this.formulaOwner;
        if (!owner || owner === this) return [];
        const parameters = this.formulaParameters;
        return Object.keys(this.variableMapping || {}).filter((name) => !parameters.includes(name));
    }

    /** @type {string[]} variables read by mapping rules that this indicator doesn't have */
    get unknownMappedVariableIdentifiers() {
        const identifiers = new Set(this.variables.map((variable) => variable.identifier));
        const unknown = new Set();
        for (const rule of Object.values(this.variableMapping || {})) {
            const syntax = syntaxOrUndefined(mappingExpression(rule));
            for (const identifier of variableReferences(syntax)) {
                if (!identifiers.has(identifier)) unknown.add(identifier);
            }
        }
        return [...unknown];
    }

    /**
     * Mapping rules adding or subtracting variables of different quantity types.
     * @type {string[]} parameter names
     */
    get incompatibleVariableMappingParameters() {
        const result = [];
        for (const [name, rule] of Object.entries(this.variableMapping || {})) {
            const syntax = syntaxOrUndefined(mappingExpression(rule));
            for (const group of additiveGroups(syntax)) {
                const types = new Set();
                for (const node of group) {
                    for (const identifier of variableReferences(node)) {
                        const variable = this.variableWithIdentifier(identifier);
                        if (variable && variable.quantityType) types.add(variable.quantityType);
                    }
                }
                if (types.size > 1) {
                    result.push(name);
                    break;
                }
            }
        }
        return result;
    }

    /** @type {Unit[]} ownSupportedUnits that aren't possible units of the quantity type */
    get unsupportedOwnUnits() {
        const quantityType = this.quantityType;
        const possible = quantityType ? quantityType.possibleUnits : [];
        if (!possible.length) return [];
        return (this.ownSupportedUnits || []).filter((unit) => !possible.includes(unit));
    }

    /** @type {boolean} from a whole number >= 0 to a whole number >= 1 (and >= the minimum), or no end */
    get performanceValueCardinalityRangeIsValid() {
        const minimum = this.performanceValueMinimumCount;
        const maximum = this.performanceValueMaximumCount;
        if (!Number.isInteger(minimum) || minimum < 0) return false;
        return maximum === Infinity || (Number.isInteger(maximum) && maximum >= 1 && maximum >= minimum);
    }

    /** @type {string[]} */
    get duplicateVariableIdentifiers() {
        const seen = new Set();
        const duplicates = new Set();
        for (const variable of this.ownVariables || []) {
            if (seen.has(variable.identifier)) duplicates.add(variable.identifier);
            seen.add(variable.identifier);
        }
        return [...duplicates];
    }
}

exports.PerformanceIndicator = PerformanceIndicator;
