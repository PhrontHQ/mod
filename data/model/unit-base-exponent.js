const { Montage } = require("core/core");
const { DataObject } = require("./data-object");

/**
 * One entry of a unit's baseQuantityExponents: baseQuantityType ^ exponent.
 * baseQuantityType is a base quantity type, never a derived one, and a plain
 * reference: the entry's own `type` (from DataObject) stays unset.
 * @class UnitBaseExponent
 * @extends DataObject
 */
exports.UnitBaseExponent = class UnitBaseExponent extends DataObject {
    static {
        Montage.defineProperties(this.prototype, {
            /** @type {Unit} the unit owning this entry; inverse of Unit.baseQuantityExponents */
            unit: { value: undefined },
            /**
             * @type {Quantity} the base quantity type raised to `exponent`, e.g. Time in
             * km/h's {Time, -1}. A reference to a quantity type, not this entry's own `type`: one-way, no
             * inverse on Quantity.
             */
            baseQuantityType: { value: undefined },
            /** @type {number} integer */
            exponent: { value: undefined },
        });
    }
};
