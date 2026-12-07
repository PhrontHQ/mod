const { Montage } = require("core/core");
const { DataObject } = require("./data-object");

/**
 * Exact rational number, for conversion factors and offsets (1 in = 0.0254 m,
 * 1 h = 3600 s, 1 mi = 1609.344 m and K = °C + 273.15 are exact). Chained
 * conversions compose exactly; converting a number rounds once, to the nearest
 * double, in toNumber().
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

    /**
     * The exact rational of a number's shortest round-trip decimal form, the
     * form JSON and JSONB carry: 0.1 is 1/10, not the double nearest to it.
     * The client and the worker then convert the same decimal.
     * @param {number} value
     * @returns {Rational}
     */
    static fromNumber(value) {
        if (typeof value !== "number" || !Number.isFinite(value)) {
            throw new RangeError(`Rational: ${value} isn't a finite number.`);
        }
        return Rational.parse(String(value));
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

    plus(other) {
        return new Rational(
            this.numerator * other.denominator + other.numerator * this.denominator,
            this.denominator * other.denominator
        );
    }

    minus(other) {
        return this.plus(new Rational(-other.numerator, other.denominator));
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

    get isZero() {
        return this.numerator === 0n;
    }

    /**
     * The double nearest to this rational, ties to even: a single rounding.
     * Exact to the last bit except for subnormal results (below 2.2e-308).
     * @returns {number}
     */
    toNumber() {
        let n = this.numerator,
            d = this.denominator;
        if (n === 0n) return 0;
        const negative = n < 0n;
        if (negative) n = -n;
        // Scale so the integer quotient has 66 or 67 bits: Number() then rounds it once.
        const shift = 66 - (bitLength(n) - bitLength(d));
        if (shift > 0) n <<= BigInt(shift);
        else d <<= BigInt(-shift);
        let q = n / d;
        // Sticky bit: a non-zero remainder still counts when Number() rounds q.
        if (q * d !== n) q |= 1n;
        const result = scaleByPowerOfTwo(Number(q), -shift);
        return negative ? -result : result;
    }

    /**
     * Multiplies a number by this rational, rounding once.
     * @deprecated Use Unit.toCanonical / Unit.convert.
     */
    applyTo(value) {
        return Rational.fromNumber(value).times(this).toNumber();
    }

    /**
     * Divides a number by this rational, rounding once.
     * @deprecated Use Unit.fromCanonical / Unit.convert.
     */
    unapplyTo(value) {
        return Rational.fromNumber(value).dividedBy(this).toNumber();
    }

    toString() {
        return this.denominator === 1n ? `${this.numerator}` : `${this.numerator}/${this.denominator}`;
    }
}

Rational.ZERO = new Rational(0n, 1n);
Rational.ONE = new Rational(1n, 1n);

function gcd(a, b) {
    while (b) [a, b] = [b, a % b];
    return a || 1n;
}

function bitLength(x) {
    return x.toString(2).length;
}

/** x × 2^e, exact while the result is a normal double. */
function scaleByPowerOfTwo(x, e) {
    while (e > 1000) {
        x *= 2 ** 1000;
        e -= 1000;
    }
    while (e < -1000) {
        x *= 2 ** -1000;
        e += 1000;
    }
    return x * 2 ** e;
}

/**
 * A unit of measurement (VIM 1.9).
 *
 * - baseQuantityExponents: the quantity dimension of what it measures, as the
 *   exponent of each base type (km/h -> Length¹·Time⁻¹)
 * - conversionFactor and conversionOffset: exact factor and offset to the
 *   canonical unit of that dimension, canonical = value × factor + offset,
 *   stored as strings ("0.0254", "1000/3600", "273.15"); the factor is unset
 *   for currencies, the offset for units that don't need one.
 *
 * Differences (a quantity type with isDifference, e.g. Temperature difference)
 * convert with the factor only: 10 °C of difference is 10 K.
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
            /** @type {string} exact decimal or ratio, added after the factor */
            conversionOffset: { value: undefined },
            /** @type {UnitBaseExponent[]} inverse of UnitBaseExponent.unit */
            baseQuantityExponents: { value: undefined },
            _vector: { value: undefined },
            _factor: { value: undefined },
            _factorSource: { value: undefined },
            _offset: { value: undefined },
            _offsetSource: { value: undefined },
        });
    }

    /**
     * A unit computed by the algebra that matches no seeded unit. Valid for
     * display and conversion, never added to any ownPossibleUnits. Products
     * never involve offsets, so a synthesized unit has none.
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

    /** @type {Rational} zero when conversionOffset is unset */
    get offset() {
        if (this._offsetSource !== this.conversionOffset) {
            this._offsetSource = this.conversionOffset;
            this._offset = Rational.parse(this.conversionOffset);
        }
        return this._offset || Rational.ZERO;
    }

    /** @type {boolean} */
    get hasOffset() {
        return !this.offset.isZero;
    }

    /** @type {boolean} factor 1 and no offset */
    get isCanonical() {
        return !!this.factor && this.factor.isOne && !this.hasOffset;
    }

    /**
     * For the validation rule: the factor and offset parse, the factor isn't
     * zero, and an offset comes with a factor.
     * @type {boolean}
     */
    get hasValidConversion() {
        try {
            const factor = Rational.parse(this.conversionFactor);
            const offset = Rational.parse(this.conversionOffset);
            if (factor && factor.isZero) return false;
            return !offset || !!factor;
        } catch (error) {
            return false;
        }
    }

    /** @type {Object<string, number>} */
    get vector() {
        if (this._vector) return this._vector;
        const { Quantity } = require("./quantity");
        return this.baseQuantityExponents ? Quantity.vectorFromBaseQuantityExponents(this.baseQuantityExponents) : {};
    }

    /** @type {string} */
    get vectorKey() {
        const { Quantity } = require("./quantity");
        return Quantity.vectorKey(this.vector);
    }

    /** @private */
    _requireFactor() {
        const factor = this.factor;
        if (!factor) throw new TypeError(`Unit ${this.symbol}: no conversion factor (e.g. a currency).`);
        return factor;
    }

    /**
     * The exact canonical value of a number in this unit.
     * @private
     * @param {number} value
     * @param {boolean} isDifference apply the factor only
     * @returns {Rational}
     */
    _exactCanonical(value, isDifference) {
        const scaled = Rational.fromNumber(value).times(this._requireFactor());
        return isDifference ? scaled : scaled.plus(this.offset);
    }

    /** value × factor + offset, rounded once. */
    toCanonical(value) {
        return this._exactCanonical(value, false).toNumber();
    }

    /** (value − offset) / factor, rounded once. */
    fromCanonical(value) {
        return Rational.fromNumber(value).minus(this.offset).dividedBy(this._requireFactor()).toNumber();
    }

    /** value × factor, rounded once: for differences. */
    toCanonicalDifference(value) {
        return this._exactCanonical(value, true).toNumber();
    }

    /** value / factor, rounded once: for differences. */
    fromCanonicalDifference(value) {
        return Rational.fromNumber(value).dividedBy(this._requireFactor()).toNumber();
    }

    /**
     * Converts a number in this unit to `unit`, directly and rounded once,
     * without going through the canonical unit. Both units must have the same
     * vector (Quantity.to checks it).
     * @param {number} value
     * @param {Unit} unit
     * @param {boolean} [isDifference=false] apply the factors only
     * @returns {number}
     */
    convert(value, unit, isDifference = false) {
        if (!unit || unit === this) return value;
        let exact = this._exactCanonical(value, isDifference);
        if (!isDifference) exact = exact.minus(unit.offset);
        return exact.dividedBy(unit._requireFactor()).toNumber();
    }
}

exports.Unit = Unit;
exports.Rational = Rational;
