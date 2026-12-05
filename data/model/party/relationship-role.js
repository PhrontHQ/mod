const { Montage } = require("core/core");
const { DataObject } = require("../data-object");

/** @returns {boolean} */
const isValueSet = (value) => value !== undefined && value !== null;
/** @returns {boolean} */
const isNonEmptyList = (value) => Array.isArray(value) && value.length > 0;
/** @returns {boolean} a Range with at least one bound */
const isBoundedRange = (value) => isValueSet(value) && (isValueSet(value.begin) || isValueSet(value.end));

/**
 * A role that parties can hold with a party.
 *
 * - Usually defined on a prototype ("Pillar Owner" on the Pillar prototype),
 *   inherited by every instance through its type chain.
 * - An instance can define its own role; if the same Role is defined higher
 *   up, the instance's wins (Party.relationshipRoles).
 * - A role defined on an instance can have a `type` (another RelationshipRole).
 *   Reading participantCardinalityRange, isRanked, assignmentDescriptor,
 *   assigneeDescriptors or rules returns this role's own value (_x), else its
 *   type's, the way a JavaScript property falls back to its prototype.
 *
 * @class RelationshipRole
 * @extends DataObject
 */
class RelationshipRole extends DataObject {
    static {
        Montage.defineProperties(this.prototype, {
            /** @type {Party} */
            party: { value: undefined },
            /** @type {Role} */
            role: { value: undefined },
            /** @type {RelationshipRole} */
            type: { value: undefined },
            /** @type {RelationshipRoleAssignment[]} */
            assignments: { value: undefined },
        });
    }

    /**
     * The value stored on this object (_name) if set, else the type's if set,
     * else the stored value (e.g. its own empty list).
     * @private
     */
    _ownOrType(propertyName, isSet = isValueSet) {
        const own = this["_" + propertyName];
        if (isSet(own)) return own;
        const next = this.type;
        const inherited = next ? next[propertyName] : undefined;
        return isSet(inherited) ? inherited : own;
    }

    /*
     * WARNING: each accessor below stores its value in _x, the private slot
     * mod's DataTrigger also uses for x, and the trigger calls these accessors.
     * But the trigger compares, and puts in its ChangeEvent, what the getter
     * returns, not _x (DataTrigger._setValue):
     * - clearing an override (x = null) reports the looked-up value as the new one;
     * - setting an override equal to the looked-up value reports no change.
     * WARNING, lists and ranges (participantCardinalityRange, assigneeDescriptors,
     * rules): DataTrigger._getValue first initializes _x to an empty collection,
     * then returns the getter's result.
     * - An empty list counts as unset, so it's looked up. But while a list is
     *   inherited, code that adds to it in place (push, splice, mod's inverse
     *   bookkeeping) changes the type's list, and the trigger observes the
     *   type's list as this object's. Assign a new list instead (x = [...x, item]).
     * - A Range with neither bound set counts as unset, so it's looked up. To
     *   override with "unbounded", set a begin, e.g. Range(0, null).
     * TODO: have DataTrigger compare and report the stored value (_x) when a
     * class defines its own accessors, not observe a collection it doesn't
     * store, and check which value saving writes (proposal 6, § 6.12). Until
     * then, a looked-up value could be saved as if it were this object's own,
     * which would stop it following later changes.
     */

    /** @type {Range} unset = 0 to unbounded */
    get participantCardinalityRange() {
        return this._ownOrType("participantCardinalityRange", isBoundedRange);
    }
    set participantCardinalityRange(value) {
        this._participantCardinalityRange = value;
    }

    /** @type {boolean} unset = false */
    get isRanked() {
        return !!this._ownOrType("isRanked");
    }
    set isRanked(value) {
        this._isRanked = value;
    }

    /** @type {ObjectDescriptor} unset = any RelationshipRoleAssignment */
    get assignmentDescriptor() {
        return this._ownOrType("assignmentDescriptor");
    }
    set assignmentDescriptor(value) {
        this._assignmentDescriptor = value;
    }

    /** @type {ObjectDescriptor[]} empty = any Party */
    get assigneeDescriptors() {
        return this._ownOrType("assigneeDescriptors", isNonEmptyList);
    }
    set assigneeDescriptors(value) {
        this._assigneeDescriptors = value;
    }

    /** @type {Criteria[]} */
    get rules() {
        return this._ownOrType("rules", isNonEmptyList);
    }
    set rules(value) {
        this._rules = value;
    }

    /** @type {number} 0 when unset */
    get minimumParticipants() {
        const range = this.participantCardinalityRange;
        return (range && typeof range.begin === "number") ? range.begin : 0;
    }

    /** @type {number} Infinity when unset */
    get maximumParticipants() {
        const range = this.participantCardinalityRange;
        return (range && typeof range.end === "number" && range.end >= 0) ? range.end : Infinity;
    }

    /**
     * True when the maximum is 1: the "single_holder" exclusion constraint applies (V3).
     * @type {boolean}
     */
    get isSingleHolder() {
        return this.maximumParticipants === 1;
    }
}

exports.RelationshipRole = RelationshipRole;
