const { Montage } = require("core/core");
const { DataObject } = require("../data-object");

/**
 * True when `range` contains `date`. An unset range, or an unset end,
 * is open-ended.
 * @param {Range} range
 * @param {Date} date
 * @returns {boolean}
 */
function isCurrent(range, date = new Date()) {
    if (!range) return true;
    if (typeof range.contains === "function") return range.contains(date);
    const { begin, end } = range;
    return (!begin || begin <= date) && (!end || date < end);
}

/**
 * True if `descriptor` is `ancestor` or one of its sub-descriptors.
 */
function isDescriptorOrSubDescriptorOf(descriptor, ancestor) {
    let current = descriptor;
    while (current) {
        if (current === ancestor) return true;
        current = current.parent;
    }
    return false;
}

/**
 * A party (the assignee) holding a relationship role with a party, for a period.
 *
 * - Not a Party: the row IS the relationship between assignee and party.
 * - existenceTimeRange (from DataObject): when it holds; ended, not deleted.
 * - Subclasses add properties (ResponsiblePartyAssignment,
 *   RelationshipSupplierAssignment); they never encode a role.
 *
 * Validation (proposal 5, § Validation), as ExpressionValidationRules in the .mjson:
 * | V1 | partyMatchesRole          | party is the role's party, or has it in its type chain |
 * | V2 | (mandatory property)      | an assignment must point to a RelationshipRole         |
 * | V3 | SQL "single_holder"       | maximum overlapping assignments; above 1: worker check |
 * | V4 | (reported, not a rule)    | minimum                                                |
 * | V5 | assigneeClassAllowed      | assignee class in the role's assigneeDescriptors       |
 * | V6 | assignmentClassAllowed    | assignment class is the role's assignmentDescriptor    |
 * | V7 | rankingRequired + SQL     | ranked roles: ranking set; unique via "unique_ranking" |
 * | V8 | prototypeHasNoAssignments | prototypes have no assignments                         |
 *
 * As noted in ExpressionValidationRule, related objects (relationshipRole,
 * party, assignee) must be fetched before the rules run.
 *
 * @class RelationshipRoleAssignment
 * @extends DataObject
 */
class RelationshipRoleAssignment extends DataObject {
    static {
        Montage.defineProperties(this.prototype, {
            /** @type {Party} */
            party: { value: undefined },
            /** @type {RelationshipRole} */
            relationshipRole: { value: undefined },
            /** @type {Party} */
            assignee: { value: undefined },
            /** @type {number} */
            ranking: { value: undefined },
            /** @type {boolean} stored copy for the V3 exclusion constraint */
            isSingleHolder: { value: undefined },
        });
    }

    /**
     * Derived: relationshipRole.role (descriptor "definition").
     * @type {Role}
     */
    get role() {
        return this.relationshipRole ? this.relationshipRole.role : undefined;
    }

    /** @type {boolean} */
    get isCurrent() {
        return isCurrent(this.existenceTimeRange, this.date || new Date());
    }

    /* ------------------------------------------------------------------ */
    /* Read by the validation rules' criteria                              */
    /* ------------------------------------------------------------------ */

    /*
     * WARNING: ExpressionValidationRule attaches a failure to the properties its
     * criteria reads that have a property descriptor (_findValidationProperties).
     * The derived properties below have none, so each criteria also reads the
     * stored property the rule is about, e.g. "!party || !relationshipRole || isPartyInRoleTypeChain".
     * TODO: once a rule can name its validation properties explicitly in mod,
     * declare them on the rules and simplify the criteria.
     */

    /**
     * V1: party is the role's party, or has it in its type chain.
     * @type {boolean}
     */
    get isPartyInRoleTypeChain() {
        const role = this.relationshipRole;
        if (!role || !this.party) return true;
        let current = this.party;
        while (current) {
            if (current === role.party) return true;
            current = current.type;
        }
        return false;
    }

    /**
     * V5: the assignee's class is one of the role's assigneeDescriptors
     * (subclasses included), or the role doesn't restrict it.
     * @type {boolean}
     */
    get isAssigneeClassAllowed() {
        const role = this.relationshipRole;
        if (!role || !this.assignee) return true;
        const allowed = role.assigneeDescriptors;
        if (!allowed || !allowed.length) return true;
        const descriptor = this.assignee.objectDescriptor;
        return allowed.some((ancestor) => isDescriptorOrSubDescriptorOf(descriptor, ancestor));
    }

    /**
     * V6: this assignment's class is the role's assignmentDescriptor
     * (or a subclass), or the role doesn't restrict it.
     * @type {boolean}
     */
    get isAssignmentClassAllowed() {
        const role = this.relationshipRole;
        if (!role) return true;
        const required = role.assignmentDescriptor;
        return !required || isDescriptorOrSubDescriptorOf(this.objectDescriptor, required);
    }
}

exports.RelationshipRoleAssignment = RelationshipRoleAssignment;
exports.isCurrent = isCurrent;
