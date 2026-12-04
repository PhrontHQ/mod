/**
 * @module mod/data/converter/unit-to-string-converter
 * @requires mod/core/converter/converter
 */
var Converter = require("../../core/converter/converter").Converter;

/* Bidirectional marks Intl inserts in some locales (e.g. ar). */
var BIDI_MARKS_RE = /[\u200e\u200f\u061c]/g;

/** @private */
function isSet(value) {
    return value !== undefined && value !== null;
}

/**
 * Trims, removes bidirectional marks, and turns any run of spaces (including
 * no-break and narrow no-break spaces) into one space.
 * @private
 */
function normalizeText(text) {
    return String(text).replace(BIDI_MARKS_RE, "").replace(/\s+/g, " ").trim();
}

/**
 * @class UnitToStringConverter
 * @classdesc Converts a Unit to the text it's written with, and back.
 *
 * - convert(unit): its symbol ("h", "JPH", "%"), or its name with style "name".
 *   Falls back to the other one when the preferred one isn't set. An empty
 *   symbol is set: it means the unit isn't written (Ratio's unit one).
 * - revert(text): the unit among `units` written that way.
 *
 * Unit names aren't localized nor pluralized yet ("1 case", "3 cases"): a
 * Unit only has one name. QuantityToStringConverter uses Intl's localized
 * names for the units Intl knows.
 *
 * @extends Converter
 */
var UnitToStringConverter = exports.UnitToStringConverter = Converter.specialize( /** @lends UnitToStringConverter# */ {

    /**
     * "symbol" or "name".
     * @type {string}
     * @default "symbol"
     */
    style: {
        value: "symbol"
    },

    /**
     * The units revert() can return, e.g. a quantity type's possibleUnits.
     * @type {Unit[]}
     * @default null
     */
    units: {
        value: null
    },

    /**
     * @function
     * @param {Unit} unit
     * @returns {string} "" without a unit
     */
    convert: {
        value: function (unit) {
            if (!unit) {
                return "";
            }
            // An empty symbol ("" for Ratio's unit one) means the unit isn't written.
            if (this.style === "name") {
                return isSet(unit.name) ? unit.name : isSet(unit.symbol) ? unit.symbol : "";
            }
            return isSet(unit.symbol) ? unit.symbol : isSet(unit.name) ? unit.name : "";
        }
    },

    /**
     * The unit of `units` (or of the given candidates) written as `text`:
     * a symbol matches exactly ("mm" isn't "Mm"); a name matches ignoring case.
     *
     * @function
     * @param {string} text
     * @param {Unit[]} [candidates] defaults to this.units
     * @returns {Unit|null}
     */
    unitWrittenAs: {
        value: function (text, candidates) {
            var units = candidates || this.units || [],
                value = normalizeText(text),
                lowerCaseValue = value.toLowerCase(),
                i;

            if (!value) {
                return null;
            }
            for (i = 0; i < units.length; i++) {
                if (units[i] && units[i].symbol && normalizeText(units[i].symbol) === value) {
                    return units[i];
                }
            }
            for (i = 0; i < units.length; i++) {
                if (units[i] && units[i].name && normalizeText(units[i].name).toLowerCase() === lowerCaseValue) {
                    return units[i];
                }
            }
            return null;
        }
    },

    /**
     * @function
     * @param {string} text
     * @returns {Unit}
     * @throws {Error} without units to choose from, or if none is written that way
     */
    revert: {
        value: function (text) {
            if (!this.units || !this.units.length) {
                throw new Error("UnitToStringConverter: no units to revert to. Set units, e.g. to a quantity type's possibleUnits.");
            }
            var unit = this.unitWrittenAs(text);
            if (!unit) {
                throw new Error('UnitToStringConverter: unknown unit "' + text + '".');
            }
            return unit;
        }
    }

});

exports.normalizeText = normalizeText;
