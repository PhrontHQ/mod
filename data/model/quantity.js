const { Montage } = require("core/core");
const { DataObject } = require("./data-object");
const { Unit, Rational } = require("./unit");

/** @returns {boolean} */
const isNonEmptyList = (value) => Array.isArray(value) && value.length > 0;

/**
 * Quantity: a value with a unit, typed by a quantity type (VIM 1.1 / 1.2).
 *
 * Quantity types are prototype instances of this same class (isType: true),
 * reached through `type`. Derived types carry `baseQuantityExponents`, their
 * quantity dimension (VIM 1.7) as the exponent of each base type; base types
 * don't.
 *
 * The algebra is one generic piece of code over exponent vectors:
 * - every quantity type and every unit compiles to a vector of exponents over
 *   the base types (axes), e.g. Speed -> {length: 1, time: -1};
 * - Ratio is the zero vector, not an axis;
 * - results get their type from the registry of seeded types by vector. Several
 *   types sharing a vector need the expected type from context. An unnamed
 *   vector is allowed for intermediate results, and refused when materialized.
 *
 * Offset scales (°C, °F): a unit's conversion can have an offset
 * (K = °C + 273.15). Values of a type with isDifference (Temperature
 * difference) convert with the factor only. Absolute values on a scale that
 * has a difference type follow its rules: absolute − absolute is a difference,
 * absolute ± difference is absolute, absolute + absolute is refused. Units with
 * an offset can't be multiplied, except in differences.
 *
 * Naming: ownPossibleUnits is what a type declares; possibleUnits merges them
 * along the type chain. Reading baseQuantityExponents returns this type's own
 * entries (_baseQuantityExponents), else its type's. isDifference and
 * isIntegerQuantity are declared on types and read along the type chain;
 * quantity values read them from their type (quantity.type.isIntegerQuantity).
 *
 * Quantity does NOT extend Number: `a / b` would silently drop the units.
 * Use plus, minus, times, dividedBy, pow, to, compare, equals.
 *
 * Values are JavaScript numbers for now. Conversions are exact rationals,
 * rounded once to the nearest double (see Unit). A number stands for its
 * shortest decimal form, as JSON writes it, so the client and the worker get
 * the same double. TODO: switch values to a decimal library (candidates are
 * listed in physical-quantity.js) after benchmarking.
 *
 * @class Quantity
 * @extends DataObject
 */
class Quantity extends DataObject {
    static {
        Montage.defineProperties(this.prototype, {
            /** @type {string} stable name of a quantity type, used as axis key for base types */
            identifier: { value: undefined },
            /** @type {string} */
            name: { value: undefined },
            /** @type {number} magnitude in `unit`; unset on quantity types */
            value: { value: undefined },
            /** @type {Quantity} the quantity type */
            type: { value: undefined },
            /** @type {Unit} */
            unit: { value: undefined },
            /** @type {Unit[]} on quantity types: curated whitelist, merged along the type chain by possibleUnits */
            ownPossibleUnits: { value: undefined },
            /**
             * Own values of isDifference and isIntegerQuantity, on quantity types.
             * @private
             */
            _isDifference: { value: undefined },
            _isIntegerQuantity: { value: undefined },
            /**
             * Vector carried by an untyped intermediate result.
             * @private
             */
            _vector: { value: undefined },
            /**
             * What canonicalValue was computed from, and its result.
             * @private
             */
            _canonicalCache: { value: undefined },
        });
    }

    /**
     * The registry of seeded quantity types and units, by vector.
     * Built once from the seeded prototypes, client-side.
     * @type {QuantityRegistry}
     */
    static get registry() {
        return this._registry || (this._registry = new QuantityRegistry());
    }

    static set registry(value) {
        this._registry = value;
    }

    /**
     * Creates a quantity value.
     * @param {number} value
     * @param {Unit} unit
     * @param {Quantity} [type] the quantity type; inferred from the unit's vector when omitted
     * @returns {Quantity}
     */
    static withValueUnitAndType(value, unit, type) {
        const quantity = new this();
        quantity.value = value;
        quantity.unit = unit;
        if (type) {
            quantity.type = type;
        } else if (unit) {
            const types = this.registry.typesForVectorKey(unit.vectorKey);
            if (types.length === 1) quantity.type = types[0];
            else quantity._vector = unit.vector;
        }
        return quantity;
    }

    /* ------------------------------------------------------------------ */
    /* Type chain                                                          */
    /* ------------------------------------------------------------------ */

    /**
     * The quantity type: itself for a type, its `type` for a value.
     * @type {Quantity}
     */
    get quantityType() {
        return this.isType ? this : this.type;
    }

    /**
     * Axis key, for base types.
     * @type {string}
     */
    get axisKey() {
        return this.identifier || this.name || (this.dataIdentifier && String(this.dataIdentifier.primaryKey));
    }

    /*
     * WARNING: baseQuantityExponents stores its value in _baseQuantityExponents, the
     * private slot mod's DataTrigger also uses, and the trigger calls this accessor.
     * DataTrigger._getValue first initializes _baseQuantityExponents to [], which
     * counts as unset here, then returns
     * the getter's result. So:
     * - a quantity value, or a type without its own entries, returns its type's
     *   list, and the trigger observes that list as this object's (one listener per
     *   quantity value on its type's list);
     * - adding an entry in place (push, or mod's inverse bookkeeping from
     *   QuantityBaseExponent.derivedQuantityType) while the list is inherited adds it to
     *   the type's list. Assign a new list instead.
     * The trigger also compares, and puts in its ChangeEvent, what the getter
     * returns, not _baseQuantityExponents (DataTrigger._setValue).
     * TODO: have DataTrigger compare and report the stored value when a class
     * defines its own accessors, not observe a collection it doesn't store, and
     * check which value saving writes (proposal 6, § 6.12).
     * isDifference and isIntegerQuantity use _isDifference and _isIntegerQuantity
     * the same way; only booleans count as set.
     */

    /**
     * The quantity dimension (VIM 1.7) of a derived type: the exponent of each
     * base type, e.g. Speed: [{Length, 1}, {Time, -1}]. This type's own entries
     * if it has any, else its type's, along the chain. Empty or unset for a base
     * type. Inverse of QuantityBaseExponent.derivedQuantityType.
     * @type {QuantityBaseExponent[]|undefined}
     */
    get baseQuantityExponents() {
        const own = this._baseQuantityExponents;
        if (isNonEmptyList(own)) return own;
        const next = this.isType ? this.type : this.quantityType;
        const inherited = next ? next.baseQuantityExponents : undefined;
        return isNonEmptyList(inherited) ? inherited : own;
    }
    set baseQuantityExponents(value) {
        this._baseQuantityExponents = value;
    }

    /**
     * This object's own boolean if set, else its type's, along the chain; false
     * if none is set.
     * @private
     */
    _ownOrTypeFlag(propertyName) {
        const own = this["_" + propertyName];
        if (typeof own === "boolean") return own;
        return this.type ? !!this.type[propertyName] : false;
    }

    /**
     * On quantity types: true for a difference between two values on an offset
     * scale (Temperature difference): conversions apply the unit's factor only.
     * Inherited along the type chain.
     * @type {boolean}
     */
    get isDifference() {
        return this._ownOrTypeFlag("isDifference");
    }
    set isDifference(value) {
        this._isDifference = value;
    }

    /**
     * On quantity types: true if values are integers (Count). Inherited along
     * the type chain; quantity values read it from their type.
     * @type {boolean}
     */
    get isIntegerQuantity() {
        return this._ownOrTypeFlag("isIntegerQuantity");
    }
    set isIntegerQuantity(value) {
        this._isIntegerQuantity = value;
    }

    /**
     * The difference type for this quantity's type: the type itself if it is
     * one, else the seeded isDifference type with the same root type
     * (Temperature -> Temperature difference). Undefined if there's none.
     * @type {Quantity|undefined}
     */
    get differenceType() {
        const type = this.quantityType;
        if (!type) return undefined;
        if (type.isDifference) return type;
        return Quantity.registry.differenceTypeFor(type);
    }

    /** @type {boolean} true for a type with baseQuantityExponents, along its type chain */
    get isDerived() {
        return isNonEmptyList(this.baseQuantityExponents);
    }

    /**
     * The root of the type chain: the base type, for types without baseQuantityExponents.
     * @type {Quantity}
     */
    get rootType() {
        let current = this.quantityType;
        while (current && current.type) current = current.type;
        return current;
    }

    /**
     * Union of ownPossibleUnits along the type chain.
     * @type {Unit[]}
     */
    get possibleUnits() {
        const units = [];
        let current = this.quantityType;
        while (current) {
            if (current.ownPossibleUnits) {
                for (const unit of current.ownPossibleUnits) {
                    if (!units.includes(unit)) units.push(unit);
                }
            }
            current = current.type;
        }
        return units;
    }

    /**
     * The canonical unit: the possible unit with factor 1 and no offset.
     * @type {Unit|undefined}
     */
    get canonicalUnit() {
        return this.possibleUnits.find((unit) => unit.isCanonical);
    }

    /* ------------------------------------------------------------------ */
    /* Vectors                                                             */
    /* ------------------------------------------------------------------ */

    /**
     * Exponent vector, e.g. {length: 1, time: -1}. Zero exponents are omitted.
     * @type {Object<string, number>}
     */
    get vector() {
        if (this._vector) return this._vector;
        const type = this.quantityType;
        if (type) {
            if (type.isDerived) return Quantity.vectorFromBaseQuantityExponents(type.baseQuantityExponents);
            const root = type.rootType;
            return root ? { [root.axisKey]: 1 } : {};
        }
        return this.unit ? this.unit.vector : {};
    }

    /** @type {string} canonical key, e.g. "length1.time-1"; "" for the zero vector */
    get vectorKey() {
        return Quantity.vectorKey(this.vector);
    }

    /**
     * The vector of a list of base quantity exponents. Entries point to base
     * types only (validated on QuantityBaseExponent and UnitBaseExponent).
     * @param {Array<{baseQuantityType: Quantity, exponent: number}>} baseQuantityExponents
     * @returns {Object<string, number>}
     */
    static vectorFromBaseQuantityExponents(baseQuantityExponents) {
        const vector = {};
        for (const entry of baseQuantityExponents) {
            const base = entry.baseQuantityType;
            if (base.isDerived) {
                throw new TypeError(`Quantity: ${base.name} is a derived type; baseQuantityType must be a base type.`);
            }
            Quantity.addVectorInto(vector, { [base.rootType.axisKey]: 1 }, entry.exponent);
        }
        return Quantity.normalizeVector(vector);
    }

    static addVectorInto(target, vector, multiplier = 1) {
        for (const axis of Object.keys(vector)) {
            target[axis] = (target[axis] || 0) + vector[axis] * multiplier;
        }
        return target;
    }

    static combineVectors(a, b, sign) {
        return Quantity.normalizeVector(Quantity.addVectorInto(Quantity.addVectorInto({}, a), b, sign));
    }

    static normalizeVector(vector) {
        const result = {};
        for (const axis of Object.keys(vector).sort()) {
            if (vector[axis] !== 0) result[axis] = vector[axis];
        }
        return result;
    }

    static vectorKey(vector) {
        return Object.keys(vector)
            .sort()
            .map((axis) => `${axis}${vector[axis]}`)
            .join(".");
    }

    /* ------------------------------------------------------------------ */
    /* Values                                                              */
    /* ------------------------------------------------------------------ */

    /**
     * For the validation rule: no value, or a finite one. NaN and ±Infinity
     * can't be stored in JSON.
     * @type {boolean}
     */
    get hasFiniteValue() {
        return this.value === undefined || this.value === null || Number.isFinite(this.value);
    }

    /**
     * For the validation rule: no value, or an integer one.
     * @type {boolean}
     */
    get isValueInteger() {
        return this.value === undefined || this.value === null || Number.isInteger(this.value);
    }

    /**
     * `value` in the canonical unit of its vector, rounded once. Differences
     * convert with the factor only. Undefined when the unit has no factor
     * (currencies). Stored by the worker with the embedded value; recomputed
     * here, identically, for in-memory use.
     * @type {number|undefined}
     */
    get canonicalValue() {
        const value = this.value,
            unit = this.unit;
        if (value === undefined || value === null) return value;
        if (!unit) return value;
        const factor = unit.factor;
        if (!factor) return undefined;
        const offset = unit.offset,
            isDifference = this.isDifference,
            cache = this._canonicalCache;
        if (cache && cache.value === value && cache.unit === unit && cache.factor === factor &&
            cache.offset === offset && cache.isDifference === isDifference) {
            return cache.result;
        }
        const result = isDifference ? unit.toCanonicalDifference(value) : unit.toCanonical(value);
        this._canonicalCache = { value, unit, factor, offset, isDifference, result };
        return result;
    }

    /**
     * This quantity's value expressed in `unit`, rounded once.
     * @private
     */
    _valueIn(unit) {
        return this.unit.convert(this.value, unit, this.isDifference);
    }

    /* ------------------------------------------------------------------ */
    /* Operations                                                          */
    /* ------------------------------------------------------------------ */

    _assertSameType(other, operation) {
        const a = this.quantityType;
        const b = other.quantityType;
        if (!a || !b || a !== b) {
            throw new TypeError(
                `Quantity.${operation}: different quantity types (${a ? a.name : "untyped"} and ${b ? b.name : "untyped"}).`
            );
        }
    }

    /**
     * How two quantities can be added or subtracted:
     * - "same": same type, not an absolute value on an offset scale;
     * - "absolutes": two absolute values on a scale with a difference type;
     * - "absoluteAndDifference" / "differenceAndAbsolute": an absolute value and
     *   a difference of its scale, in that order.
     * @private
     */
    _sumKind(other, operation) {
        const a = this.quantityType;
        const b = other.quantityType;
        if (a && b) {
            if (a === b) return !a.isDifference && a.differenceType ? "absolutes" : "same";
            if (!a.isDifference && b.isDifference && a.differenceType === b) return "absoluteAndDifference";
            if (a.isDifference && !b.isDifference && b.differenceType === a) return "differenceAndAbsolute";
        }
        this._assertSameType(other, operation);
    }

    plus(other) {
        const kind = this._sumKind(other, "plus");
        if (kind === "absolutes") {
            throw new TypeError(
                `Quantity.plus: two ${this.quantityType.name} values can't be added; add a ${this.differenceType.name} instead.`
            );
        }
        if (kind === "differenceAndAbsolute") return other.plus(this);
        return Quantity.withValueUnitAndType(this.value + other._valueIn(this.unit), this.unit, this.quantityType);
    }

    minus(other) {
        const kind = this._sumKind(other, "minus");
        if (kind === "differenceAndAbsolute") {
            throw new TypeError(
                `Quantity.minus: a ${other.quantityType.name} value can't be subtracted from a ${this.quantityType.name}.`
            );
        }
        const type = kind === "absolutes" ? this.differenceType : this.quantityType;
        return Quantity.withValueUnitAndType(this.value - other._valueIn(this.unit), this.unit, type);
    }

    /**
     * Refuses an absolute value in a unit with an offset: 2 × 20 °C or °C·s are meaningless.
     * @private
     */
    _assertMultiplicative(operation) {
        if (this.unit && this.unit.hasOffset && !this.isDifference) {
            throw new TypeError(
                `Quantity.${operation}: ${this.unit.symbol} has an offset; use ${this.canonicalUnit ? this.canonicalUnit.symbol : "its canonical unit"}, or a ${this.differenceType ? this.differenceType.name : "difference"}.`
            );
        }
    }

    times(other, expectedType) {
        this._assertMultiplicative("times");
        if (typeof other === "number") {
            return Quantity.withValueUnitAndType(this.value * other, this.unit, this.quantityType);
        }
        other._assertMultiplicative("times");
        return this._combine(other, 1, this.value * other.value, expectedType);
    }

    dividedBy(other, expectedType) {
        this._assertMultiplicative("dividedBy");
        if (typeof other === "number") {
            if (other === 0) throw new RangeError("Quantity.dividedBy: division by zero.");
            return Quantity.withValueUnitAndType(this.value / other, this.unit, this.quantityType);
        }
        other._assertMultiplicative("dividedBy");
        if (!other.value) throw new RangeError("Quantity.dividedBy: division by zero.");
        return this._combine(other, -1, this.value / other.value, expectedType);
    }

    pow(n, expectedType) {
        if (!Number.isInteger(n)) throw new TypeError("Quantity.pow: the exponent must be an integer.");
        this._assertMultiplicative("pow");
        const vector = Quantity.normalizeVector(
            Object.fromEntries(Object.entries(this.vector).map(([axis, exponent]) => [axis, exponent * n]))
        );
        const factor = this.unit.factor.pow(n);
        const unit = Quantity.registry.unitForVectorAndFactor(vector, factor, expectedType) ||
            Unit.synthesize(vector, factor, `${this.unit.symbol}${superscript(n)}`);
        return Quantity._result(Math.pow(this.value, n), unit, vector, expectedType);
    }

    _combine(other, sign, value, expectedType) {
        const vector = Quantity.combineVectors(this.vector, other.vector, sign);
        const factor = sign === 1 ? this.unit.factor.times(other.unit.factor) : this.unit.factor.dividedBy(other.unit.factor);
        const unit = Quantity.registry.unitForVectorAndFactor(vector, factor, expectedType) ||
            Unit.synthesize(vector, factor, `${this.unit.symbol}·${other.unit.symbol}${sign === 1 ? "" : "⁻¹"}`);
        return Quantity._result(value, unit, vector, expectedType);
    }

    static _result(value, unit, vector, expectedType) {
        const quantity = new Quantity();
        quantity.value = value;
        quantity.unit = unit;
        const type = Quantity.registry.inferType(vector, expectedType);
        if (type) quantity.type = type;
        else quantity._vector = vector; // unnamed intermediate result
        return quantity;
    }

    /**
     * Converts to another unit of the same vector, directly and rounded once.
     * Differences convert with the factors only.
     * @param {Unit} unit
     * @returns {Quantity}
     */
    to(unit) {
        if (!unit || unit === this.unit) return this;
        if (unit.vectorKey !== this.unit.vectorKey) {
            throw new TypeError(`Quantity.to: ${this.unit.symbol} can't be converted to ${unit.symbol}.`);
        }
        if (!unit.factor || !this.unit.factor) {
            throw new TypeError(`Quantity.to: no fixed conversion between ${this.unit.symbol} and ${unit.symbol} (e.g. currencies).`);
        }
        return Quantity.withValueUnitAndType(this._valueIn(unit), unit, this.quantityType);
    }

    /**
     * Compares in canonical units: -1, 0 or 1. Used by green conditions.
     * Values without a canonical value (currencies) compare only in the same unit.
     */
    compare(other) {
        this._assertSameType(other, "compare");
        let a = this.canonicalValue;
        let b = other.canonicalValue;
        if (a === undefined || b === undefined) {
            if (this.unit !== other.unit) {
                throw new TypeError(
                    `Quantity.compare: no fixed conversion between ${this.unit ? this.unit.symbol : "no unit"} and ${other.unit ? other.unit.symbol : "no unit"} (e.g. currencies).`
                );
            }
            a = this.value;
            b = other.value;
        }
        return a < b ? -1 : a > b ? 1 : 0;
    }

    equals(other) {
        return !!other && this.quantityType === other.quantityType && this.compare(other) === 0;
    }

    /**
     * Gives an intermediate result its final type. Refuses a vector no type has,
     * or several types without an expected one.
     * @param {Quantity} [expectedType]
     * @returns {Quantity}
     */
    materialize(expectedType) {
        if (expectedType && this.quantityType === expectedType) return this;
        const type = Quantity.registry.inferType(this.vector, expectedType);
        if (!type) {
            throw new TypeError(`Quantity.materialize: no quantity type has the vector "${this.vectorKey}"${expectedType ? ` matching ${expectedType.name}` : ""}.`);
        }
        return Quantity.withValueUnitAndType(this.value, this.unit, type);
    }

    [Symbol.toPrimitive](hint) {
        if (hint === "number") {
            if (this.vectorKey !== "") {
                throw new TypeError(`Quantity: a ${this.quantityType ? this.quantityType.name : this.vectorKey} can't be used as a plain number. Use canonicalValue or an explicit method.`);
            }
            return this.canonicalValue;
        }
        return this.toString();
    }

    /**
     * A plain, locale-independent form, for logs and debugging. To display a
     * quantity, use a QuantityToStringConverter (mod/data/converter).
     */
    toString() {
        if (this.isType) return this.name || "";
        return `${this.value} ${this.unit ? this.unit.symbol || this.unit.name : ""}`.trim();
    }
}

/**
 * Seeded quantity types and units, indexed by vector key.
 */
class QuantityRegistry {
    constructor() {
        this._typesByVectorKey = new Map();
        this._unitsByVectorKey = new Map();
    }

    registerType(type) {
        const key = type.vectorKey;
        const types = this._typesByVectorKey.get(key) || [];
        if (!types.includes(type)) types.push(type);
        this._typesByVectorKey.set(key, types);
        type.possibleUnits.forEach((unit) => this.registerUnit(unit));
        return this;
    }

    registerUnit(unit) {
        const key = unit.vectorKey;
        const units = this._unitsByVectorKey.get(key) || [];
        if (!units.includes(unit)) units.push(unit);
        this._unitsByVectorKey.set(key, units);
        return this;
    }

    typesForVectorKey(key) {
        return this._typesByVectorKey.get(key) || [];
    }

    /**
     * The seeded isDifference type with the same root type as `type`.
     * @param {Quantity} type
     * @returns {Quantity|undefined}
     */
    differenceTypeFor(type) {
        const root = type.rootType;
        return this.typesForVectorKey(type.vectorKey).find(
            (candidate) => candidate !== type && candidate.isDifference && candidate.rootType === root
        );
    }

    /**
     * A seeded unit with this vector and factor, and no offset. The expected
     * type's possible units come first: a torque in N·m, not J.
     */
    unitForVectorAndFactor(vector, factor, expectedType) {
        if (!factor) return undefined;
        const matches = (unit) => unit.factor && !unit.hasOffset && unit.factor.equals(factor);
        if (expectedType) {
            const key = Quantity.vectorKey(vector);
            const preferred = expectedType.possibleUnits.find((unit) => unit.vectorKey === key && matches(unit));
            if (preferred) return preferred;
        }
        const units = this._unitsByVectorKey.get(Quantity.vectorKey(vector)) || [];
        return units.find(matches);
    }

    /**
     * One type for the vector -> it. Several -> the expected one, if among them.
     * None, or ambiguous without context -> undefined (refused when materialized).
     */
    inferType(vector, expectedType) {
        const types = this.typesForVectorKey(Quantity.vectorKey(vector));
        if (expectedType) return types.includes(expectedType) ? expectedType : undefined;
        return types.length === 1 ? types[0] : undefined;
    }
}

function superscript(n) {
    const digits = { "-": "⁻", 0: "⁰", 1: "¹", 2: "²", 3: "³", 4: "⁴", 5: "⁵", 6: "⁶", 7: "⁷", 8: "⁸", 9: "⁹" };
    return String(n).split("").map((c) => digits[c] || c).join("");
}

exports.Quantity = Quantity;
exports.QuantityRegistry = QuantityRegistry;
