// Number and String formatting functions from Google Closure Library
// http://code.google.com/closure/library/
// /library/format/format.js

// Copyright 2010 The Closure Library Authors. All Rights Reserved.
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//      http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS-IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.
//
// Copyright © 2011 Andrew Plummer
//
// Permission is hereby granted, free of charge, to any person obtaining a copy
// of this software and associated documentation files (the “Software”), to
// deal in the Software without restriction, including without limitation the
// rights to use, copy, modify, merge, publish, distribute, sub-license, and/or
// sell copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions:
//
// The above copyright notice, and every other copyright notice found in this
// software, and all the attributions in every file, and this permission notice
// shall be included in all copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED “AS IS”, WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED
//
/**
 * @module mod/core/converter/number-converter
 * @requires mod/core/converter/converter
 * @requires mod/core/locale
 */
var Converter = require("./converter").Converter;
var Validator = require("./converter").Validator;
var isNumber = require("./converter").isNumber;
var Locale = require("../locale").Locale;
require('../shim/string');

/**
 * Regular expression for detecting scaling units, such as K, M, G, etc. for
 * converting a string representation to a numeric value.  Also allow 'k' to be
 * aliased to 'K'.  These could be used for SI (powers of 1000) or Binary
 * (powers of 1024) conversions.  Also allow final 'B' to be interpreted as
 * byte-count, implicitly triggering binary conversion (e.g., '10.2MB').
 * @type {RegExp}
 * @memberof module:mod/core/converter#
 * @private
 */
var SCALED_NUMERIC_RE_ = /^([\-]?\d+\.?\d*)([K,M,G,T,P,k,m,u,n]?)[B]?$/;

/**
 * Ordered list of scaling prefixes in decreasing order.
 * @memberof module:mod/converter#
 * @type {Array}
 * @private
 */
    // kishore - changed prefix 'G' to 'B' to represent Billion
var NUMERIC_SCALE_PREFIXES_ = [
    'P', 'T', 'B', 'M', 'K', '', 'm', 'u', 'n'
];


/**
 * Scaling factors for conversion of numeric value to string.  SI conversion.
 * @memberof module:mod/converter#
 * @type {Object}
 * @private
 */
var NUMERIC_SCALES_SI_ = exports.NUMERIC_SCALES_SI_ = {
    '': 1,
    'n': 1e-9,
    'u': 1e-6,
    'm': 1e-3,
    'k': 1e3,
    'K': 1e3,
    'M': 1e6,
    'B': 1e9,
    'T': 1e12,
    'P': 1e15
};

/**
 * Scaling factors for conversion of numeric value to string. Binary conversion.
 * @memberof module:mod/converter#
 * @type {Object}
 * @private
 */
var NUMERIC_SCALES_BINARY_ = exports.NUMERIC_SCALES_BINARY_ = {
    '': 1,
    'n': Math.pow(1024, -3),
    'u': Math.pow(1024, -2),
    'm': 1.0 / 1024,
    'k': 1024,
    'K': 1024,
    'M': Math.pow(1024, 2),
    'G': Math.pow(1024, 3),
    'T': Math.pow(1024, 4),
    'P': Math.pow(1024, 5)
};

/**
 * Converts a numeric value to string, using specified conversion scales.
 * @memberof module:mod/converter#
 * @param {number} val Value to be converted.
 * @param {Object} conversion Dictionary of scaling factors.
 * @param {number} optDecimals The number of decimals to use.  Default is 2.
 * @param {string} optSuffix Optional suffix to append.
 * @returns {string} The human readable form of the byte size.
 * @private
 */
var _numericValueToString = exports._numericValueToString = function (val, conversion, optDecimals, optSuffix, prefixes) {
    prefixes = prefixes || NUMERIC_SCALE_PREFIXES_;
    var origVal = val;
    var symbol = '';
    var scale = 1;
    if (val < 0) {
        val = -val;
    }
    for (var i = 0; i < prefixes.length; i++) {
        var unit = prefixes[i];
        scale = conversion[unit];
        if (val >= scale || (scale <= 1 && val > 0.1 * scale)) {
            // Treat values less than 1 differently, allowing 0.5 to be "0.5" rather
            // than "500m"
            symbol = unit;
            break;
        }
    }
    if (!symbol) {
        scale = 1;
    }
    if (optSuffix) {
        symbol += optSuffix;
    }
    // FIX: isDef(0) is false, so 0 decimals used to give 2. Only an unset value means 2.
    var ex = Math.pow(10, optDecimals === undefined || optDecimals === null ? 2 : optDecimals);
    return Math.round(origVal / scale * ex) / ex + symbol;
};

/**
 * Converts a string to numeric value, taking into account the units.
 * @memberof module:mod/converter#
 * @param {string} stringValue String to be converted to numeric value.
 * @param {Object} conversion Dictionary of conversion scales.
 * @returns {number} Numeric value for string.  If it cannot be converted, returns NaN.
 * @private
 */
var _stringToNumericValue = function (stringValue, conversion) {
    var match = stringValue.match(SCALED_NUMERIC_RE_);
    if (!match) {
        return NaN;
    }
    return match[1] * conversion[match[2]];
};


/**
 * Checks whether string value containing scaling units (K, M, G, T, P, m, u,
 * n) can be converted to a number.
 * Where there is a decimal, there must be a digit to the left of the decimal
 * point.
 * Negative numbers are valid.
 * @example 0, 1, 1.0, 10.4K, 2.3M, -0.3P, 1.2m
 * @memberof module:mod/core/converter#
 * @function
 * @param {string} val String value to check.
 * @returns {boolean} true If the string could be converted to a numeric value.
 */
var isConvertableScaledNumber = function (val) {
    return SCALED_NUMERIC_RE_.test(val);
};


/**
 * Converts a string to numeric value, taking into account the units.
 * If string ends in 'B', use binary conversion.
 * @memberof module:mod/core/converter#
 * @function
 * @param {string} stringValue String to be converted to numeric value.
 * @returns {number} Numeric value for string.
 */
var stringToNumericValue = exports.stringToNumericValue = function (stringValue) {
    if (stringValue.endsWith('B')) {
        return _stringToNumericValue(
            stringValue, NUMERIC_SCALES_BINARY_);
    }
    return _stringToNumericValue(
        stringValue, NUMERIC_SCALES_SI_);
};



/**
 * Converts a numeric value to string representation. SI conversion.
 * @memberof module:mod/core/converter#
 * @function
 * @param {number} val Value to be converted.
 * @param {number} optDecimals The number of decimals to use. Defaults to 2.
 * @returns {string} String representation of number.
 */
var numericValueToString = exports.numericValueToString = function (val, optDecimals) {
    return _numericValueToString(val, NUMERIC_SCALES_SI_, optDecimals);
};


/* -------------------------------------------------------------------------- */
/* Locale-aware formatting and parsing, shared with the unit and quantity      */
/* converters (mod/data/converter).                                            */
/* -------------------------------------------------------------------------- */

/**
 * The Intl locale identifier and numbering system of a locale given as a
 * Locale, a locale identifier, or nothing (then Locale.userLocale).
 *
 * Read at each call, so a converter without its own locale follows changes of
 * Locale.userLocales. On a worker, which serves many users, give converters a
 * locale explicitly: the one carried by the operation being handled.
 *
 * @param {Locale|string} [locale]
 * @returns {{identifier: string|undefined, numberingSystem: string|undefined}}
 */
var intlLocaleOf = exports.intlLocaleOf = function (locale) {
    var resolved = locale || Locale.userLocale;
    if (typeof resolved === "string") {
        return {identifier: resolved, numberingSystem: undefined};
    }
    return {
        identifier: resolved ? resolved.identifier : undefined,
        numberingSystem: resolved ? resolved.numberingSystem : undefined
    };
};

var _numberFormats = new Map();

/**
 * A cached Intl.NumberFormat for a locale and options. Options set to
 * undefined are ignored by Intl, which lets callers remove a default.
 *
 * Cached by locale and options rather than on each converter, so changing a
 * converter's locale or decimals can't leave a stale formatter behind.
 *
 * @param {Locale|string} [locale]
 * @param {Object} [options] Intl.NumberFormat options
 * @returns {Intl.NumberFormat}
 */
var numberFormat = exports.numberFormat = function (locale, options) {
    var intlLocale = intlLocaleOf(locale),
        resolvedOptions = Object.assign({}, options),
        key, format;

    if (intlLocale.numberingSystem && !resolvedOptions.numberingSystem) {
        resolvedOptions.numberingSystem = intlLocale.numberingSystem;
    }
    key = (intlLocale.identifier || "") + "|" + JSON.stringify(resolvedOptions);
    format = _numberFormats.get(key);
    if (!format) {
        if (_numberFormats.size > 256) {
            _numberFormats.clear();
        }
        format = new Intl.NumberFormat(intlLocale.identifier, resolvedOptions);
        _numberFormats.set(key, format);
    }
    return format;
};

var _numberSymbols = new Map();

/**
 * The symbols a locale writes numbers with: group and decimal separators,
 * minus sign, and digits (e.g. Arabic-Indic digits in ar-EG), found with
 * Intl.NumberFormat.prototype.formatToParts.
 *
 * @param {Locale|string} [locale]
 * @returns {{group: string, decimal: string, minusSign: string, digits: Map<string, string>}}
 */
var numberSymbols = exports.numberSymbols = function (locale) {
    var format = numberFormat(locale),
        resolved = format.resolvedOptions(),
        key = resolved.locale + "|" + resolved.numberingSystem,
        symbols = _numberSymbols.get(key),
        parts, digitString, i;

    if (!symbols) {
        symbols = {group: ",", decimal: ".", minusSign: "-", digits: new Map()};
        parts = format.formatToParts(-1234567.8);
        for (i = 0; i < parts.length; i++) {
            if (parts[i].type === "group") symbols.group = parts[i].value;
            else if (parts[i].type === "decimal") symbols.decimal = parts[i].value;
            else if (parts[i].type === "minusSign") symbols.minusSign = parts[i].value;
        }
        digitString = numberFormat(locale, {useGrouping: false}).format(9876543210);
        for (i = 0; i < digitString.length; i++) {
            symbols.digits.set(digitString[i], String(9 - i));
        }
        symbols.isWhitespaceGroup = /\s/.test(symbols.group);
        symbols.isApostropheGroup = symbols.group === "'" || symbols.group === "\u2019";
        _numberSymbols.set(key, symbols);
    }
    return symbols;
};

/* Bidirectional marks Intl inserts in some locales (e.g. ar). */
var BIDI_MARKS_RE = /[\u200e\u200f\u061c]/g;
exports.BIDI_MARKS_RE = BIDI_MARKS_RE;

/**
 * Rewrites a number written for a locale with ASCII digits, "." and "-", or
 * returns null if the text isn't a number in that locale. Strict: anything
 * that isn't a digit, the locale's separators or a sign makes it null, so
 * "12abc" isn't read as 12.
 *
 * - Group separators are removed. When the locale's is a space (fr-FR's narrow
 *   no-break space, sv-SE's no-break space), any space is accepted, since
 *   that's what people type. When it's an apostrophe (de-CH), both ' and ’ are.
 * - The locale's digits are read as well as ASCII digits.
 * - "-", "−" (U+2212) and the locale's minus sign are all read as minus.
 *
 * @private
 * @param {string} text
 * @param {Locale|string} [locale]
 * @returns {string|null} e.g. "-1234.5"
 */
var normalizeLocalizedNumber = function (text, locale) {
    var symbols = numberSymbols(locale),
        value = String(text).replace(BIDI_MARKS_RE, "").trim(),
        normalized = "",
        i, character;

    for (i = 0; i < value.length; i++) {
        character = value[i];
        if (character >= "0" && character <= "9") {
            normalized += character;
        } else if (symbols.digits.has(character)) {
            normalized += symbols.digits.get(character);
        } else if (character === symbols.decimal) {
            normalized += ".";
        } else if (
            character === symbols.group ||
            (symbols.isWhitespaceGroup && /\s/.test(character)) ||
            (symbols.isApostropheGroup && (character === "'" || character === "\u2019"))
        ) {
            continue;
        } else if (character === symbols.minusSign || character === "-" || character === "\u2212") {
            normalized += "-";
        } else if (character === "+") {
            normalized += "+";
        } else {
            return null;
        }
    }
    if (!/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(normalized)) {
        return null;
    }
    return normalized;
};

/**
 * Parses a number written for a locale. Strict: anything that isn't a digit,
 * the locale's separators or a sign makes it NaN, so "12abc" isn't read as 12.
 * See normalizeLocalizedNumber for what's accepted.
 *
 * @param {string} text
 * @param {Locale|string} [locale]
 * @returns {number} NaN if the text isn't a number in that locale
 */
var parseLocalizedNumber = exports.parseLocalizedNumber = function (text, locale) {
    var normalized = normalizeLocalizedNumber(text, locale);
    return normalized === null ? NaN : Number(normalized);
};

/**
 * Options of the Intl.NumberFormat used to shorten numbers: CLDR's short
 * compact notation, e.g. 1.5K and 2M in en-US, 1,5 Mio. in de-DE, 1,5 B (bin)
 * in tr-TR, 150万 in ja-JP. Some locales don't shorten thousands (de-DE
 * shows 12.345).
 * @private
 */
var COMPACT_OPTIONS = {notation: "compact", compactDisplay: "short"};

var _compactScales = new Map();

/**
 * The words or abbreviations a locale shortens numbers with, and the power of
 * ten each stands for, found by formatting 1, 2 and 5 × 10^3 to 10^18 in the
 * locale's short compact notation.
 *
 * @param {Locale|string} [locale]
 * @returns {Array<{text: string, exponent: number}>} longest text first, e.g.
 * [{text: "Mio.", exponent: 6}, {text: "Mrd.", exponent: 9}, ...] for de-DE
 */
var compactScales = exports.compactScales = function (locale) {
    var format = numberFormat(locale, Object.assign({maximumFractionDigits: 0}, COMPACT_OPTIONS)),
        resolved = format.resolvedOptions(),
        key = resolved.locale + "|" + resolved.numberingSystem,
        scales = _compactScales.get(key),
        seen, exponent, multiples, i, value, parts, j, text, digits, shown;

    if (!scales) {
        scales = [];
        seen = new Map();
        multiples = [1, 2, 5];
        for (exponent = 3; exponent <= 18; exponent++) {
            for (i = 0; i < multiples.length; i++) {
                value = multiples[i] * Math.pow(10, exponent);
                parts = format.formatToParts(value);
                text = "";
                digits = "";
                for (j = 0; j < parts.length; j++) {
                    if (parts[j].type === "compact") {
                        text += parts[j].value;
                    } else if (parts[j].type === "integer" || parts[j].type === "group" ||
                               parts[j].type === "decimal" || parts[j].type === "fraction") {
                        digits += parts[j].value;
                    }
                }
                text = text.replace(/\s+/g, " ").trim();
                shown = parseLocalizedNumber(digits, locale);
                if (text && shown > 0 && !seen.has(text)) {
                    seen.set(text, true);
                    scales.push({text: text, exponent: Math.round(Math.log10(value / shown))});
                }
            }
        }
        scales.sort(function (a, b) {
            return b.text.length - a.text.length;
        });
        _compactScales.set(key, scales);
    }
    return scales;
};

/**
 * Parses a number shortened the way the locale shortens numbers, e.g.
 * "1.5K" in en-US, "1,51 Mio." in de-DE, "150.9万" in ja-JP. The
 * abbreviation can come before or after the number, with or without a
 * space, in any case ("1.5k" is read as 1500 in en-US).
 *
 * Returns NaN for text without one of the locale's abbreviations, including
 * plain numbers: use parseLocalizedNumber for those.
 *
 * @param {string} text
 * @param {Locale|string} [locale]
 * @returns {number}
 */
var parseCompactNumber = exports.parseCompactNumber = function (text, locale) {
    var value = String(text).replace(BIDI_MARKS_RE, "").replace(/\s+/g, " ").trim(),
        scales = compactScales(locale),
        lowerValue = value.toLowerCase(),
        pass, i, scale, candidate, subject, rest, normalized;

    // Exact case first, so a locale distinguishing two abbreviations by case keeps them apart.
    for (pass = 0; pass < 2; pass++) {
        subject = pass === 0 ? value : lowerValue;
        for (i = 0; i < scales.length; i++) {
            scale = scales[i];
            candidate = pass === 0 ? scale.text : scale.text.toLowerCase();
            rest = null;
            if (subject.length > candidate.length && subject.slice(-candidate.length) === candidate) {
                rest = value.slice(0, -candidate.length);
            } else if (subject.length > candidate.length && subject.slice(0, candidate.length) === candidate) {
                rest = value.slice(candidate.length);
            }
            if (rest !== null) {
                normalized = normalizeLocalizedNumber(rest, locale);
                if (normalized !== null) {
                    // Through the decimal string, so 1.51 × 10^6 is exactly 1510000.
                    return Number(normalized + "e" + scale.exponent);
                }
            }
        }
    }
    return NaN;
};


/**
 * @class NumberValidator
 * @classdesc Validates that a string can be represented as a numeric value, and returns the numeric value.
 * @extends Validator
 */
var NumberValidator = exports.NumberValidator = Validator.specialize( /** @lends NumberValidator# */ {

    /**
     * Indicates whether floating point values are allowed.
     * If `true` (the default), any number is accepted.
     * If `false`, only integers are: "1.9" is refused, not truncated to 1.
     * @type {Property}
     * @default {boolean} true
     */
    allowFloat: {
        value: true
    },

    /**
     * If `false`, negative numbers are refused.
     * @type {Property}
     * @default {boolean} true
     */
    allowNegative: {
        value: true
    },

    /**
     * The locale numbers are written for. Unset: Locale.userLocale.
     * @type {Locale|string}
     * @default null
     */
    locale: {
        value: null
    },

    /**
     * Determines if the parameter `v` is a number or not.
     * @function
     * @param {string} v The value to validate as a number.
     * @returns {number} num An integer or float, if the value provided to the
     * function can parsed as a number;
     * otherwise returns an error.
     */
    validate: {
        value: function (v) {
            var num;

            // FIX: a number used to reach v.replace() and throw a TypeError.
            if (isNumber(v)) {
                num = v;
            } else {
                // FIX: was v.replace(/,/g, '') then parseFloat: "1,5" in de-DE gave 15, "12abc" gave 12.
                num = parseLocalizedNumber(v === undefined || v === null ? "" : v, this.locale);
            }

            if (isNaN(num)) {
                return {message: 'Invalid Number'};
            }
            // FIX: allowFloat: false used to truncate ("1.9" -> 1).
            if (this.allowFloat !== true && !Number.isInteger(num)) {
                return {message: 'Invalid Integer'};
            }
            // FIX: allowNegative used to be ignored.
            if (this.allowNegative === false && num < 0) {
                return {message: 'Negative Number Not Allowed'};
            }
            return num;
        }
    }

});


/**
 * @class NumberConverter
 * @classdesc Formats a number for easier readability, in a locale.
 *
 * Formatting uses Intl.NumberFormat: group and decimal separators, and digits,
 * are the locale's. The locale is `locale` if set, else Locale.userLocale,
 * read at each conversion.
 *
 * With `shorten`, numbers are abbreviated the way the locale abbreviates
 * them (1.5K, 1,5 Mio., 150万), and revert() reads those abbreviations back.
 */
var NumberConverter = exports.NumberConverter = Converter.specialize( /** @lends NumberConverter# */ {

    /**
     * Allow partial conversion
     * @type {Property}
     * @default {boolean} false
     */
    allowPartialConversion: {
        value: false
    },

    /**
     * @type {Function}
     * @default {attribute} NumberValidator Uses this object.
     */
    validator: {
        value: new NumberValidator()
    },

    /**
     * If true, numbers are abbreviated with the locale's short compact
     * notation: 1.5K and 2M in en-US, 1,5 Mio. in de-DE, 150万 in ja-JP.
     * `decimals` is the maximum number of decimals of the abbreviated number
     * (1.51M with 2). `forceDecimals` doesn't apply, so 100000 is 100K, not
     * 100.00K. revert() reads the locale's abbreviations, as well as plain
     * numbers.
     *
     * Unlike before, values under 1 aren't shown with SI prefixes (0.05 used to
     * be 50m, easily read as 50 million), and values from 10^15 keep the
     * largest abbreviation (1000T in en-US, used to be 1P).
     * @type {boolean}
     * @default null
     */
    shorten: {
        value: null
    },

    _decimals: {
        value: undefined
    },

    /**
     * Maximum number of decimals shown; also the minimum when forceDecimals
     * is true. 0 shows whole numbers.
     * @type {number}
     * @default 2
     */
    decimals: {
        get: function () {
            return this._decimals === undefined || this._decimals === null ? 2 : this._decimals;
        },
        set: function (value) {
            this._decimals = value;
        }
    },

    /**
     * True when decimals was set, rather than defaulting to 2. Lets a
     * QuantityToStringConverter keep a currency's own number of decimals.
     * @type {boolean}
     */
    hasSpecifiedDecimals: {
        get: function () {
            return this._decimals !== undefined && this._decimals !== null;
        }
    },

    /**
     * @type {Property}
     * @default {boolean} false
     */
    forceDecimals: {
        value: false
    },

    /**
     * @type {Property}
     * @default {number} null
     */
    round: {
        value: null
    },

    _locale: {
        value: null
    },

    /**
     * The locale numbers are written for: a Locale, or a locale identifier.
     * Unset: Locale.userLocale, read at each conversion.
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

    _reg: {
        value: /(\d+)(\d{3})/
    },

    /**
     * @type {Property}
     * @default {boolean} true
     */
    allowFloat: {
        value: true
    },

    /**
     * @type {Property}
     * @default {boolean} true
     */
    allowNegative: {
        value: true
    },

    /**
     * Not used by convert() anymore, which formats with Intl.NumberFormat.
     * Kept for subclasses that call it.
     * @deprecated
     */
    // credit: sugar.js - https://github.com/andrewplummer/Sugar
    _makeReadable: {
        value: function (num, comma, period) {
            comma = comma || ',';
            period = period || '.';
            var split = num.toString().split('.');

            var numeric = split[0];
            while (this._reg.test(numeric)) {
                numeric = numeric.replace(this._reg, '$1' + comma + '$2');
            }

            var afterDecimal = split.length > 1 ? split[1] : '';
            if (this.forceDecimals) {
                while (afterDecimal.length < this.decimals) {
                    afterDecimal += '0';
                }
            }

            var decimal = afterDecimal.length > 0 ? period + afterDecimal : '';
            return numeric + decimal;
        }
    },

    /**
     * The Intl.NumberFormat options for decimals and forceDecimals.
     * @function
     * @returns {Object}
     */
    numberFormatOptions: {
        value: function () {
            var decimals = this.decimals;
            if (decimals === undefined || decimals === null) {
                decimals = 2;
            }
            return {
                minimumFractionDigits: this.forceDecimals ? decimals : 0,
                maximumFractionDigits: decimals
            };
        }
    },

    /**
     * Formats a number with this converter's decimals, forceDecimals and round.
     * Used by convert(), and by converters composing this one, such as
     * QuantityToStringConverter, which add a unit or a currency.
     *
     * @function
     * @param {number} value
     * @param {Object} [overrides] Intl.NumberFormat options merged over this
     * converter's, e.g. {style: "unit", unit: "hour"}
     * @param {Locale|string} [locale] defaults to this.locale
     * @returns {string}
     */
    formatNumber: {
        value: function (value, overrides, locale) {
            var number = this.round ? Math.round(value) : value,
                options = this.numberFormatOptions();
            if (overrides) {
                Object.assign(options, overrides);
            }
            return numberFormat(locale || this.locale, options).format(number);
        }
    },

    /**
     * Parses a number written for a locale, applying allowFloat and
     * allowNegative.
     *
     * @function
     * @param {string} stringValue
     * @param {Locale|string} [locale] defaults to this.locale
     * @returns {number}
     * @throws {Error} if it isn't an allowed number
     */
    parseNumber: {
        value: function (stringValue, locale) {
            // The validator is shared by all instances: set it up just before using it.
            this.validator.allowFloat = this.allowFloat;
            this.validator.allowNegative = this.allowNegative;
            this.validator.locale = locale || this.locale;

            var result = this.validator.validate(stringValue);

            if (isNumber(result)) {
                return result;
            } else {
                // error object {code, message}
                throw new Error(result.message);
            }
        }
    },

    /**
     * @function
     * @param {number} value The value to convert.
     * @returns {string}
     */
    convert: {
        value: function (v) {
            if (this.shorten) {
                // FIX: used numericValueToString, which ignores the locale (1.51M in de-DE,
                // where 1,51 Mio. is expected, and 1.5K in tr-TR, where B means thousand).
                return this.formatNumber(v, Object.assign({minimumFractionDigits: 0}, COMPACT_OPTIONS));
            }
            // FIX: was Math.pow(10, this.decimals || 2), so decimals: 0 gave 2 decimals,
            // and _makeReadable always used "," and ".".
            return this.formatNumber(v);
        }
    },

    /**
     * @function
     * @param {string} stringValue The string representation of a number, in
     * this converter's locale; with `shorten`, possibly abbreviated (1.5K).
     * @returns {number} The numeric value validated with to {@link
     * NumberConverter#validator}.
     * @throws {Error} if the return value of {@link
     * NumberConverter#validator#validate} is not a number
     * @see NumberConverter#validator
     * @see NumberConverter#allowFloat
     * @see NumberConverter#allowNegative
     */
    revert: {
        value: function (stringValue) {
            var expanded;
            if (this.shorten && typeof stringValue === "string") {
                expanded = parseCompactNumber(stringValue, this.locale);
                if (!isNaN(expanded)) {
                    // Through parseNumber, so allowFloat and allowNegative still apply.
                    return this.parseNumber(expanded);
                }
            }
            return this.parseNumber(stringValue);
        }
    }

});
