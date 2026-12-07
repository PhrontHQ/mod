const { Montage } = require("core/core");
const { DataObject } = require("./data-object");

/**
 * One entry of a derived quantity type's baseQuantityExponents: baseQuantityType ^ exponent.
 * baseQuantityType is a base quantity type, never a derived one, and a plain
 * reference: the entry's own `type` (from DataObject) stays unset.
 * @class QuantityBaseExponent
 * @extends DataObject
 */
exports.QuantityBaseExponent = class QuantityBaseExponent extends DataObject {
    static {
        Montage.defineProperties(this.prototype, {
            /** @type {Quantity} the derived quantity type owning this entry; inverse of Quantity.baseQuantityExponents */
            derivedQuantityType: { value: undefined },
            /**
             * @type {Quantity} the base quantity type raised to `exponent`, e.g. Time in
             * Speed's {Time, -1}. A reference to a quantity type, not this entry's own `type`: one-way, no
             * inverse on Quantity.
             */
            baseQuantityType: { value: undefined },
            /** @type {number} integer */
            exponent: { value: undefined },
        });
    }
};
