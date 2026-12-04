const { Montage } = require("core/core");
const { DataObject } = require("./data-object");

/**
 * One factor of a derived quantity type's composition: baseQuantity ^ exponent.
 * @class QuantityCompositionEntry
 * @extends DataObject
 */
exports.QuantityCompositionEntry = class QuantityCompositionEntry extends DataObject {
    static {
        Montage.defineProperties(this.prototype, {
            /** @type {Quantity} */
            derivedType: { value: undefined },
            /** @type {Quantity} */
            baseQuantity: { value: undefined },
            /** @type {number} */
            exponent: { value: undefined },
        });
    }
};
