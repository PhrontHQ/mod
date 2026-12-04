const { Montage } = require("core/core");
const { DataObject } = require("./data-object");
const { Unit, Rational } = require("./unit");

/** @returns {boolean} */
const isNonEmptyList = (value) => Array.isArray(value) && value.length > 0;

/**
 * Quantity: a value with a unit, typed by a quantity type (VIM 1.1 / 1.2).
 *
 * Quantity types are prototype instances of this same class (isType: true),
 * reached through `type`. Derived types carry `composition`; base types don't.
 *
 * The algebra is one generic piece of code over exponent vectors:
 * - every quantity type and every unit compiles to a vector of exponents over
 *   the base types (axes), e.g. Speed -> {length: 1, time: -1};
 * - Ratio is the zero vector, not an axis;
 * - results get their type from the registry of seeded types by vector. Several
 *   types sharing a vector need the expected type from context. An unnamed
 *   vector is allowed for intermediate results, and refused when materialized.
 *
 * Naming: ownPossibleUnits is what a type declares; possibleUnits merges them
 * along the type chain. Reading composition returns this type's own entries
 * (_composition), else its type's.
 *
 * Quantity does NOT extend Number: `a / b` would silently drop the units.
 * Use plus, minus, times, dividedBy, pow, to, compare, equals.
 *
 * Values are JavaScript numbers for now. Conversion factors are exact rationals
 * (see Unit). TODO: switch values to a decimal library (candidates are listed in
 * physical-quantity.js) after benchmarking.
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
            /** @type {boolean} */
            wholeNumbers: { value: undefined },
            /**
             * Vector carried by an untyped intermediate result.
             * @private
             */
            _vector: { value: undefined },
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
     * WARNING: composition stores its value in _composition, the private slot mod's
     * DataTrigger also uses, and the trigger calls this accessor. DataTrigger._getValue
     * first initializes _composition to [], which counts as unset here, then returns
     * the getter's result. So:
     * - a quantity value, or a type without its own entries, returns its type's
     *   list, and the trigger observes that list as this object's (one listener per
     *   quantity value on its type's list);
     * - adding an entry in place (push, or mod's inverse bookkeeping from
     *   QuantityCompositionEntry.derivedType) while the list is inherited adds it to
     *   the type's list. Assign a new list instead.
     * The trigger also compares, and puts in its ChangeEvent, what the getter
     * returns, not _composition (DataTrigger._setValue).
     * TODO: have DataTrigger compare and report the stored value when a class
     * defines its own accessors, not observe a collection it doesn't store, and
     * check which value saving writes (proposal 6, § 6.12).
     */

    /**
     * This type's own entries if it has any, else its type's, along the chain.
     * Empty or unset for a base type.
     * @type {QuantityCompositionEntry[]|undefined}
     */
    get composition() {
        const own = this._composition;
        if (isNonEmptyList(own)) return own;
        const next = this.isType ? this.type : this.quantityType;
        const inherited = next ? next.composition : undefined;
        return isNonEmptyList(inherited) ? inherited : own;
    }
    set composition(value) {
        this._composition = value;
    }

    /** @type {boolean} true for a type with a composition, along its type chain */
    get isDerived() {
        return isNonEmptyList(this.composition);
    }

    /**
     * The root of the type chain: the base type, for types without composition.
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
     * The canonical unit: the possible unit whose conversion factor is 1.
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
            if (type.isDerived) return Quantity.vectorFromComposition(type.composition);
            const root = type.rootType;
            return root ? { [root.axisKey]: 1 } : {};
        }
        return this.unit ? this.unit.vector : {};
    }

    /** @type {string} canonical key, e.g. "length1.time-1"; "" for the zero vector */
    get vectorKey() {
        return Quantity.vectorKey(this.vector);
    }

    static vectorFromComposition(composition) {
        const vector = {};
        for (const entry of composition) {
            const base = entry.baseQuantity;
            // A composition entry may point to a derived type: expand it.
            const baseVector = base.isDerived
                ? Quantity.vectorFromComposition(base.composition)
                : { [base.rootType.axisKey]: 1 };
            Quantity.addVectorInto(vector, baseVector, entry.exponent);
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
     * `value` in the canonical unit of its vector. Stored by the worker as the
     * embedded "…Canonical" column; recomputed here for in-memory use.
     * @type {number|undefined}
     */
    get canonicalValue() {
        if (this.value === undefined || this.value === null) return this.value;
        if (!this.unit) return this.value;
        return this.unit.toCanonical(this.value);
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

    plus(other) {
        this._assertSameType(other, "plus");
        return Quantity.withValueUnitAndType(this.value + other.to(this.unit).value, this.unit, this.quantityType);
    }

    minus(other) {
        this._assertSameType(other, "minus");
        return Quantity.withValueUnitAndType(this.value - other.to(this.unit).value, this.unit, this.quantityType);
    }

    times(other, expectedType) {
        if (typeof other === "number") {
            return Quantity.withValueUnitAndType(this.value * other, this.unit, this.quantityType);
        }
        return this._combine(other, 1, this.value * other.value, expectedType);
    }

    dividedBy(other, expectedType) {
        if (typeof other === "number") {
            if (other === 0) throw new RangeError("Quantity.dividedBy: division by zero.");
            return Quantity.withValueUnitAndType(this.value / other, this.unit, this.quantityType);
        }
        if (!other.value) throw new RangeError("Quantity.dividedBy: division by zero.");
        return this._combine(other, -1, this.value / other.value, expectedType);
    }

    pow(n, expectedType) {
        if (!Number.isInteger(n)) throw new TypeError("Quantity.pow: the exponent must be an integer.");
        const vector = Quantity.normalizeVector(
            Object.fromEntries(Object.entries(this.vector).map(([axis, exponent]) => [axis, exponent * n]))
        );
        const unit = Quantity.registry.unitForVectorAndFactor(vector, this.unit.factor.pow(n)) ||
            Unit.synthesize(vector, this.unit.factor.pow(n), `${this.unit.symbol}${superscript(n)}`);
        return Quantity._result(Math.pow(this.value, n), unit, vector, expectedType);
    }

    _combine(other, sign, value, expectedType) {
        const vector = Quantity.combineVectors(this.vector, other.vector, sign);
        const factor = sign === 1 ? this.unit.factor.times(other.unit.factor) : this.unit.factor.dividedBy(other.unit.factor);
        const unit = Quantity.registry.unitForVectorAndFactor(vector, factor) ||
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
     * Converts to another unit of the same vector.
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
        const value = unit.fromCanonical(this.unit.toCanonical(this.value));
        return Quantity.withValueUnitAndType(value, unit, this.quantityType);
    }

    /**
     * Compares in canonical units: -1, 0 or 1. Used by green conditions.
     */
    compare(other) {
        this._assertSameType(other, "compare");
        const a = this.canonicalValue;
        const b = other.canonicalValue;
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

    unitForVectorAndFactor(vector, factor) {
        const units = this._unitsByVectorKey.get(Quantity.vectorKey(vector)) || [];
        return units.find((unit) => unit.factor && factor && unit.factor.equals(factor));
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
