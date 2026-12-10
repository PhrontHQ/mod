const { Montage } = require("core/core");
const { DataObject } = require("../data-object");

/**
 * A performance indicator that a party treats as key: its place on the
 * party's board, and the party's own performance target, success criteria and
 * warning criteria. "Key" is a property of this pairing, not of the indicator.
 * Listing is not measuring: values are PartyPerformanceIndicatorMeasurements.
 *
 * Resolution, for each of performanceTarget, successCriteria, warningCriteria:
 * measurement (target only) -> this PartyPerformanceIndicator -> the indicator
 * and its type chain.
 *
 * @class PartyPerformanceIndicator
 * @extends DataObject
 */
exports.PartyPerformanceIndicator = class PartyPerformanceIndicator extends DataObject {
    static {
        Montage.defineProperties(this.prototype, {
            /** @type {Party} the party for which the indicator is key, like a measurement's subject */
            subject: { value: undefined },
            /** @type {PerformanceIndicator} */
            performanceIndicator: { value: undefined },
            /** @type {number} fractional index */
            order: { value: undefined },
            /** @type {boolean} */
            isHidden: { value: false },
        });
    }

    /**
     * The value stored on this PartyPerformanceIndicator (_name), else the indicator's.
     * @private
     */
    _ownOrIndicator(propertyName) {
        const own = this["_" + propertyName];
        if (own !== undefined && own !== null) return own;
        return this.performanceIndicator ? this.performanceIndicator[propertyName] : undefined;
    }

    /*
     * WARNING: each accessor below stores its value in _x, the private slot
     * mod's DataTrigger also uses for x, and the trigger calls these accessors.
     * But the trigger compares, and puts in its ChangeEvent, what the getter
     * returns, not _x (DataTrigger._setValue):
     * - clearing an override (x = null) reports the looked-up value as the new one;
     * - setting an override equal to the looked-up value reports no change.
     * TODO: have DataTrigger compare and report the stored value (_x) when a
     * class defines its own accessors, and check which value saving writes
     * (proposal 6, § 6.12). Until then, a looked-up value could be saved as if
     * it were this object's own, which would stop it following later changes.
     */

    /** @type {Quantity} the party's performance target, else the indicator's */
    get performanceTarget() {
        return this._ownOrIndicator("performanceTarget");
    }
    set performanceTarget(value) {
        this._performanceTarget = value;
    }

    /** @type {Criteria} the party's success criteria, else the indicator's */
    get successCriteria() {
        return this._ownOrIndicator("successCriteria");
    }
    set successCriteria(value) {
        this._successCriteria = value;
    }

    /** @type {Criteria} the party's warning criteria, else the indicator's */
    get warningCriteria() {
        return this._ownOrIndicator("warningCriteria");
    }
    set warningCriteria(value) {
        this._warningCriteria = value;
    }
};
