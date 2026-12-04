const { Montage } = require("core/core");
const { DataObject } = require("./data-object");

/**
 * One factor of a unit's composition: baseQuantity ^ exponent.
 * @class UnitCompositionEntry
 * @extends DataObject
 */
exports.UnitCompositionEntry = class UnitCompositionEntry extends DataObject {
    static {
        Montage.defineProperties(this.prototype, {
            /** @type {Unit} */
            unit: { value: undefined },
            /** @type {Quantity} */
            baseQuantity: { value: undefined },
            /** @type {number} */
            exponent: { value: undefined },
        });
    }
};
