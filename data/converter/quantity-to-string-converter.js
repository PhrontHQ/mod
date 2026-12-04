/**
 * @module mod/data/converter/quantity-to-string-converter
 * @requires mod/core/converter/converter
 * @requires mod/core/converter/number-converter
 * @requires mod/core/locale
 * @requires mod/data/converter/unit-to-string-converter
 * @requires mod/data/model/quantity
 */
var Converter = require("../../core/converter/converter").Converter,
    numberConverterModule = require("../../core/converter/number-converter"),
    NumberConverter = numberConverterModule.NumberConverter,
    numberFormat = numberConverterModule.numberFormat,
    numberSymbols = numberConverterModule.numberSymbols,
    Locale = require("../../core/locale").Locale,
    unitToStringConverterModule = require("./unit-to-string-converter"),
    UnitToStringConverter = unitToStringConverterModule.UnitToStringConverter,
    normalizeText = unitToStringConverterModule.normalizeText,
    Quantity = require("../model/quantity").Quantity;

var BIDI_MARKS_RE = /[\u200e\u200f\u061c]/g;

/* ------------------------------------------------------------------------ */
/* Which units Intl formats                                                 */
/* ------------------------------------------------------------------------ */

var _supportedIntlUnits = null,
    _supportedCurrencies = null;

function supportedValues(key) {
    if (typeof Intl.supportedValuesOf === "function") {
        try {
            return new Set(Intl.supportedValuesOf(key));
        } catch (error) {
            // fall through
        }
    }
    return null;
}

/**
 * Whether Intl.NumberFormat formats a unit identifier, simple ("hour") or
 * compound ("kilometer-per-hour").
 * @private
 */
function isIntlUnit(identifier) {
    if (!_supportedIntlUnits) {
        _supportedIntlUnits = supportedValues("unit") || new Set();
    }
    var parts = identifier.split("-per-"),
        i;
    if (parts.length > 2) {
        return false;
    }
    if (_supportedIntlUnits.size) {
        for (i = 0; i < parts.length; i++) {
            if (!_supportedIntlUnits.has(parts[i])) {
                return false;
            }
        }
        return true;
    }
    // Engines without Intl.supportedValuesOf: ask NumberFormat.
    try {
        new Intl.NumberFormat("en", {style: "unit", unit: identifier});
        return true;
    } catch (error) {
        return false;
    }
}

/**
 * Whether a three-letter code is an ISO 4217 currency Intl knows. Intl accepts
 * any well-formed code ("JPH" would be formatted as a currency), so the list
 * of supported currencies is checked.
 * @private
 */
function isIntlCurrency(code) {
    if (!/^[A-Z]{3}$/.test(code)) {
        return false;
    }
    if (!_supportedCurrencies) {
        _supportedCurrencies = supportedValues("currency") || new Set();
    }
    return _supportedCurrencies.size ? _supportedCurrencies.has(code) : true;
}

var _intlUnitByUnit = new WeakMap();

/**
 * The Intl unit identifier a Unit matches, or null:
 * - unit.intlUnitIdentifier, if set (not declared on Unit yet; see proposal 6, § 6.14);
 * - "percent" for the % symbol;
 * - else its identifier in kebab case ("kilometerPerHour" -> "kilometer-per-hour"),
 *   if Intl formats that unit.
 *
 * @param {Unit} unit
 * @returns {string|null}
 */
function intlUnitIdentifierOf(unit) {
    if (!unit) {
        return null;
    }
    if (unit.intlUnitIdentifier) {
        return unit.intlUnitIdentifier;
    }
    var cached = _intlUnitByUnit.get(unit),
        identifier, result;
    if (cached && cached.source === unit.identifier + "|" + unit.symbol) {
        return cached.value;
    }
    result = null;
    if (unit.symbol === "%") {
        result = "percent";
    } else if (unit.identifier) {
        identifier = String(unit.identifier).replace(/([a-z0-9])([A-Z])/g, "$1-$2").replace(/[\s_]+/g, "-").toLowerCase();
        if (isIntlUnit(identifier)) {
            result = identifier;
        }
    }
    _intlUnitByUnit.set(unit, {source: unit.identifier + "|" + unit.symbol, value: result});
    return result;
}

/**
 * The ISO 4217 code of a currency unit, or null. A currency has no
 * conversion factor and an ISO 4217 code as symbol.
 *
 * @param {Unit} unit
 * @returns {string|null}
 */
function intlCurrencyOf(unit) {
    if (!unit || !unit.symbol || unit.conversionFactor) {
        return null;
    }
    return isIntlCurrency(unit.symbol) ? unit.symbol : null;
}

/**
 * True if the quantity's type, or one along its type chain, has whole-number values.
 * @private
 */
function hasWholeNumbers(quantity) {
    var current = quantity && quantity.quantityType;
    while (current) {
        if (current.wholeNumbers === true) {
            return true;
        }
        if (current.wholeNumbers === false) {
            return false;
        }
        current = current.type;
    }
    return false;
}

var _unitPatterns = new Map();

/**
 * How a locale writes a number and a unit abbreviation, read from how Intl
 * writes 3 kg: whether the unit comes first, and what separates them.
 * Used for units Intl doesn't know, like JPH, so they're placed like the units
 * Intl formats on the same screen, whatever the engine's CLDR version.
 *
 * @param {Locale|string} locale
 * @param {string} unitDisplay "short", "narrow" or "long"
 * @returns {{unitFirst: boolean, separator: string}}
 */
function unitPattern(locale, unitDisplay) {
    var format = numberFormat(locale, {style: "unit", unit: "kilogram", unitDisplay: unitDisplay || "short"}),
        key = format.resolvedOptions().locale + "|" + format.resolvedOptions().numberingSystem + "|" + unitDisplay,
        pattern = _unitPatterns.get(key),
        parts, numberIndex, unitIndex, from, to, separator, i;

    if (!pattern) {
        parts = format.formatToParts(3);
        numberIndex = -1;
        unitIndex = -1;
        for (i = 0; i < parts.length; i++) {
            if (parts[i].type === "integer" && numberIndex === -1) numberIndex = i;
            if (parts[i].type === "unit" && unitIndex === -1) unitIndex = i;
        }
        separator = " ";
        if (numberIndex !== -1 && unitIndex !== -1) {
            from = Math.min(numberIndex, unitIndex) + 1;
            to = Math.max(numberIndex, unitIndex);
            separator = "";
            for (i = from; i < to; i++) {
                separator += parts[i].value;
            }
        }
        pattern = {unitFirst: unitIndex !== -1 && unitIndex < numberIndex, separator: separator};
        _unitPatterns.set(key, pattern);
    }
    return pattern;
}

/**
 * @class QuantityToStringConverter
 * @classdesc Converts a Quantity to localized text, and back.
 *
 * Composed of a NumberConverter, for the number, and a UnitToStringConverter,
 * for units Intl doesn't know. Both are created by default and can be replaced
 * or adjusted, e.g. `numberConverter.decimals`.
 *
 * convert(quantity) shows the value in its own unit, or in `unit` if set:
 * - currencies (a unit with no conversion factor and an ISO 4217 code as
 *   symbol, e.g. USD): Intl's currency format, with the currency's usual number
 *   of decimals unless numberConverter.decimals is set;
 * - units Intl formats (percent, hour, kilometer-per-hour...): Intl places
 *   and names the unit. The % unit is formatted as Intl's "percent" unit, not
 *   style "percent", which would multiply the value by 100;
 * - other units (JPH, working days...): the number and the unit's symbol,
 *   placed the way the locale places "kg" (see unitPattern);
 * - types with whole-number values (Count) show no decimals unless
 *   numberConverter.decimals is set.
 *
 * revert(text) reads a number and, optionally, a unit:
 * - "3 h" -> 3 hours; the unit is looked up among `unit`, the possible units of
 *   `quantityType`, and unitToStringConverter.units, by its symbol, its name,
 *   or the way Intl writes it in this locale;
 * - "3" -> 3 in `unit`; without `unit`, it throws;
 * - "" -> null.
 *
 * The locale is `locale` if set, else Locale.userLocale, read at each
 * conversion. On a worker, set `locale` from the operation being handled.
 *
 * @extends Converter
 */
var QuantityToStringConverter = exports.QuantityToStringConverter = Converter.specialize( /** @lends QuantityToStringConverter# */ {

    _numberConverter: {
        value: null
    },

    /**
     * Formats and parses the number. Its decimals, forceDecimals, round,
     * allowFloat and allowNegative apply; its locale doesn't: this converter
     * gives it its own.
     * @type {NumberConverter}
     */
    numberConverter: {
        get: function () {
            if (!this._numberConverter) {
                this._numberConverter = new NumberConverter();
            }
            return this._numberConverter;
        },
        set: function (value) {
            this._numberConverter = value;
        }
    },

    _unitToStringConverter: {
        value: null
    },

    /**
     * Writes and reads units Intl doesn't format.
     * @type {UnitToStringConverter}
     */
    unitToStringConverter: {
        get: function () {
            if (!this._unitToStringConverter) {
                this._unitToStringConverter = new UnitToStringConverter();
            }
            return this._unitToStringConverter;
        },
        set: function (value) {
            this._unitToStringConverter = value;
        }
    },

    /**
     * The unit values are shown in, and the unit of a number entered without
     * one. Unset: values are shown in their own unit, and a unit must be typed.
     * @type {Unit}
     * @default null
     */
    unit: {
        value: null
    },

    /**
     * The quantity type of reverted values. Its possible units are the units
     * revert() recognizes.
     * @type {Quantity}
     * @default null
     */
    quantityType: {
        value: null
    },

    /**
     * How Intl writes the units it knows: "short" (3 hr), "narrow" (3h) or "long" (3 hours).
     * @type {string}
     * @default "short"
     */
    unitDisplay: {
        value: "short"
    },

    _locale: {
        value: null
    },

    /**
     * A Locale or a locale identifier. Unset: Locale.userLocale, read at each conversion.
     * @type {Locale|string}
     */
    locale: {
        get: function () {
            return this._locale || Locale.userLocale;
        },
        set: function (value) {
            this._locale = value;
        }
    },

    /**
     * The Intl.NumberFormat options for the number of decimals.
     * @private
     */
    _fractionDigitOptions: {
        value: function (quantity, isCurrency) {
            var numberConverter = this.numberConverter;
            if (numberConverter.hasSpecifiedDecimals) {
                return numberConverter.numberFormatOptions();
            }
            if (isCurrency) {
                // Intl uses the currency's usual number of decimals (2 for USD, 0 for JPY).
                return {minimumFractionDigits: undefined, maximumFractionDigits: undefined};
            }
            if (hasWholeNumbers(quantity)) {
                return {minimumFractionDigits: 0, maximumFractionDigits: 0};
            }
            return numberConverter.numberFormatOptions();
        }
    },

    /**
     * @function
     * @param {Quantity} quantity
     * @returns {string} "" for no quantity, or one without a value
     */
    convert: {
        value: function (quantity) {
            if (!quantity || quantity.value === undefined || quantity.value === null) {
                return "";
            }
            var shown = this.unit && quantity.unit !== this.unit ? quantity.to(this.unit) : quantity,
                unit = shown.unit,
                locale = this.locale,
                numberConverter = this.numberConverter,
                currency = intlCurrencyOf(unit),
                intlUnit = currency ? null : intlUnitIdentifierOf(unit),
                options = this._fractionDigitOptions(shown, !!currency),
                number, symbol, pattern;

            if (currency) {
                options.style = "currency";
                options.currency = currency;
                return numberConverter.formatNumber(shown.value, options, locale);
            }
            if (intlUnit) {
                options.style = "unit";
                options.unit = intlUnit;
                options.unitDisplay = this.unitDisplay;
                return numberConverter.formatNumber(shown.value, options, locale);
            }

            number = numberConverter.formatNumber(shown.value, options, locale);
            symbol = this.unitToStringConverter.convert(unit);
            if (!symbol) {
                return number;
            }
            pattern = unitPattern(locale, this.unitDisplay);
            return pattern.unitFirst ? symbol + pattern.separator + number : number + pattern.separator + symbol;
        }
    },

    /**
     * The units revert() can recognize: unit, quantityType's possible units,
     * then unitToStringConverter.units.
     * @type {Unit[]}
     */
    candidateUnits: {
        get: function () {
            var units = [],
                lists = [
                    this.unit ? [this.unit] : [],
                    this.quantityType ? this.quantityType.possibleUnits : [],
                    this.unitToStringConverter.units || []
                ],
                i, j;
            for (i = 0; i < lists.length; i++) {
                for (j = 0; j < lists[i].length; j++) {
                    if (lists[i][j] && units.indexOf(lists[i][j]) === -1) {
                        units.push(lists[i][j]);
                    }
                }
            }
            return units;
        }
    },

    /**
     * The texts a unit can be written with in a locale: its symbol, its name,
     * and, for units Intl formats, Intl's short, narrow and long forms
     * (singular and plural).
     * @private
     */
    _textsOfUnit: {
        value: function (unit, locale) {
            var texts = [],
                currency = intlCurrencyOf(unit),
                intlUnit = currency ? null : intlUnitIdentifierOf(unit),
                samples = [1, 3, 2.5],
                displays, i, j, k, parts, text;

            function add(value) {
                value = value && normalizeText(value);
                if (value && texts.indexOf(value) === -1) {
                    texts.push(value);
                }
            }

            add(unit.symbol);
            add(unit.name);
            if (currency) {
                displays = ["symbol", "narrowSymbol", "code"];
                for (i = 0; i < displays.length; i++) {
                    parts = numberFormat(locale, {style: "currency", currency: currency, currencyDisplay: displays[i]}).formatToParts(3);
                    for (k = 0; k < parts.length; k++) {
                        if (parts[k].type === "currency") add(parts[k].value);
                    }
                }
            } else if (intlUnit) {
                displays = ["short", "narrow", "long"];
                for (i = 0; i < displays.length; i++) {
                    for (j = 0; j < samples.length; j++) {
                        parts = numberFormat(locale, {style: "unit", unit: intlUnit, unitDisplay: displays[i]}).formatToParts(samples[j]);
                        text = "";
                        for (k = 0; k < parts.length; k++) {
                            if (parts[k].type === "unit" || parts[k].type === "percentSign") text += parts[k].value;
                        }
                        add(text);
                    }
                }
            }
            return texts;
        }
    },

    /**
     * Parses the number, or returns undefined if it isn't one.
     * @private
     */
    _numberOrUndefined: {
        value: function (text, locale) {
            if (!text) {
                return undefined;
            }
            try {
                return this.numberConverter.parseNumber(text, locale);
            } catch (error) {
                return undefined;
            }
        }
    },

    /**
     * @private
     */
    _quantity: {
        value: function (value, unit) {
            return Quantity.withValueUnitAndType(value, unit, this.quantityType || undefined);
        }
    },

    /**
     * @function
     * @param {string} text
     * @returns {Quantity|null} null for empty text
     * @throws {Error} if the text isn't a number, optionally with a known unit,
     * or has no unit and `unit` isn't set
     */
    revert: {
        value: function (text) {
            if (text === undefined || text === null) {
                return null;
            }
            var locale = this.locale,
                value = normalizeText(text),
                units, candidates, symbols, negative, body, number, i, j, rest, entry;

            if (!value) {
                return null;
            }

            number = this._numberOrUndefined(value, locale);
            if (number !== undefined) {
                if (!this.unit) {
                    throw new Error('QuantityToStringConverter: "' + text + '" has no unit, and no default unit is set.');
                }
                return this._quantity(number, this.unit);
            }

            // A leading minus sign can come before a currency symbol ("-$3.00").
            symbols = numberSymbols(locale);
            negative = false;
            body = value;
            if (body[0] === "-" || body[0] === "\u2212" || body[0] === symbols.minusSign) {
                negative = true;
                body = body.slice(1).trim();
            }

            units = this.candidateUnits;
            candidates = [];
            for (i = 0; i < units.length; i++) {
                var texts = this._textsOfUnit(units[i], locale);
                for (j = 0; j < texts.length; j++) {
                    candidates.push({unit: units[i], text: texts[j]});
                }
            }
            // Longest first, so "mm" is tried before "m".
            candidates.sort(function (a, b) {
                return b.text.length - a.text.length;
            });

            for (i = 0; i < candidates.length; i++) {
                entry = candidates[i];
                rest = null;
                if (body.length > entry.text.length && body.slice(-entry.text.length) === entry.text) {
                    rest = body.slice(0, -entry.text.length);
                } else if (body.length > entry.text.length && body.slice(0, entry.text.length) === entry.text) {
                    rest = body.slice(entry.text.length);
                }
                if (rest !== null) {
                    number = this._numberOrUndefined(rest.trim(), locale);
                    if (number !== undefined) {
                        if (negative) {
                            if (this.numberConverter.allowNegative === false) {
                                throw new Error("Negative Number Not Allowed");
                            }
                            number = -number;
                        }
                        return this._quantity(number, entry.unit);
                    }
                }
            }

            throw new Error('QuantityToStringConverter: can\'t read "' + text + '" as a quantity' +
                (units.length ? "." : ": no units to recognize. Set unit or quantityType."));
        }
    }

}, {

    intlUnitIdentifierOf: {
        value: intlUnitIdentifierOf
    },

    intlCurrencyOf: {
        value: intlCurrencyOf
    },

    unitPattern: {
        value: unitPattern
    }

});
