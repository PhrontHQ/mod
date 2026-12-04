const { Montage } = require("core/core");
const { DataObject } = require("./data-object");

/**
 * Exact rational number, for conversion factors (1 in = 0.0254 m, 1 h = 3600 s
 * and 1 mi = 1609.344 m are exact). Chained conversions compose exactly.
 */
class Rational {
    static parse(text) {
        if (text === undefined || text === null || text === "") return undefined;
        if (text instanceof Rational) return text;
        const value = String(text).trim();
        if (value.includes("/")) {
            const [n, d] = value.split("/");
            return Rational.parse(n).dividedBy(Rational.parse(d));
        }
        const match = /^([+-]?)(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(value);
        if (!match) throw new Error(`Invalid conversion factor "${text}".`);
        const [, sign, intPart, fracPart = "", exp = "0"] = match;
        let numerator = BigInt((sign === "-" ? "-" : "") + ((intPart || "0") + fracPart));
        let denominator = 10n ** BigInt(fracPart.length);
        const e = parseInt(exp, 10);
        if (e > 0) numerator *= 10n ** BigInt(e);
        if (e < 0) denominator *= 10n ** BigInt(-e);
        return new Rational(numerator, denominator);
    }

    constructor(numerator, denominator = 1n) {
        if (denominator === 0n) throw new RangeError("Rational: zero denominator.");
        if (denominator < 0n) {
            numerator = -numerator;
            denominator = -denominator;
        }
        const g = gcd(numerator < 0n ? -numerator : numerator, denominator);
        this.numerator = numerator / g;
        this.denominator = denominator / g;
        Object.freeze(this);
    }

    times(other) {
        return new Rational(this.numerator * other.numerator, this.denominator * other.denominator);
    }

    dividedBy(other) {
        return new Rational(this.numerator * other.denominator, this.denominator * other.numerator);
    }

    pow(n) {
        if (n === 0) return new Rational(1n, 1n);
        const base = n > 0 ? this : new Rational(this.denominator, this.numerator);
        const e = BigInt(Math.abs(n));
        return new Rational(base.numerator ** e, base.denominator ** e);
    }

    equals(other) {
        return !!other && this.numerator === other.numerator && this.denominator === other.denominator;
    }

    get isOne() {
        return this.numerator === 1n && this.denominator === 1n;
    }

    /** Multiplies a number by this factor, dividing last to limit rounding. */
    applyTo(value) {
        return (value * Number(this.numerator)) / Number(this.denominator);
    }

    /** Divides a number by this factor. */
    unapplyTo(value) {
        return (value * Number(this.denominator)) / Number(this.numerator);
    }

    toString() {
        return this.denominator === 1n ? `${this.numerator}` : `${this.numerator}/${this.denominator}`;
    }
}

function gcd(a, b) {
    while (b) [a, b] = [b, a % b];
    return a || 1n;
}

/**
 * A unit of measurement (VIM 1.9).
 *
 * - composition: expression in base quantity types (km/h -> Length¹·Time⁻¹)
 * - conversionFactor: exact factor to the canonical unit of that composition,
 *   stored as a string ("0.0254", "1000/3600"); unset for currencies.
 *
 * Replaces the former `dimension` (PhysicalDimension) property.
 *
 * @class Unit
 * @extends DataObject
 */
class Unit extends DataObject {
    static {
        Montage.defineProperties(this.prototype, {
            /** @type {string} */
            identifier: { value: undefined },
            /** @type {string} */
            name: { value: undefined },
            /** @type {string} */
            symbol: { value: undefined },
            /** @type {string} exact decimal or ratio */
            conversionFactor: { value: undefined },
            /** @type {UnitCompositionEntry[]} */
            composition: { value: undefined },
            _vector: { value: undefined },
            _factor: { value: undefined },
            _factorSource: { value: undefined },
        });
    }

    /**
     * A unit computed by the algebra that matches no seeded unit. Valid for
     * display and conversion, never added to any ownPossibleUnits.
     */
    static synthesize(vector, factor, symbol) {
        const unit = new Unit();
        unit._vector = vector;
        unit._factor = factor;
        unit._factorSource = factor ? factor.toString() : undefined;
        unit.conversionFactor = unit._factorSource;
        unit.symbol = symbol;
        unit.name = symbol;
        unit.isSynthesized = true;
        return unit;
    }

    /** @type {Rational|undefined} */
    get factor() {
        if (this._factorSource !== this.conversionFactor) {
            this._factorSource = this.conversionFactor;
            this._factor = Rational.parse(this.conversionFactor);
        }
        return this._factor;
    }

    /** @type {boolean} */
    get isCanonical() {
        return !!this.factor && this.factor.isOne;
    }

    /** @type {Object<string, number>} */
    get vector() {
        if (this._vector) return this._vector;
        const { Quantity } = require("./quantity");
        return this.composition ? Quantity.vectorFromComposition(this.composition) : {};
    }

    /** @type {string} */
    get vectorKey() {
        const { Quantity } = require("./quantity");
        return Quantity.vectorKey(this.vector);
    }

    toCanonical(value) {
        if (!this.factor) throw new TypeError(`Unit ${this.symbol}: no conversion factor (e.g. a currency).`);
        return this.factor.applyTo(value);
    }

    fromCanonical(value) {
        if (!this.factor) throw new TypeError(`Unit ${this.symbol}: no conversion factor (e.g. a currency).`);
        return this.factor.unapplyTo(value);
    }
}

exports.Unit = Unit;
exports.Rational = Rational;
