const { Montage } = require("core/core");
const { RoleAssignment, isCurrent } = require("../role-assignment");

/**
 * A party (the assignee) holding a role with a party, for a period.
 *
 * - assignee, ranking, isSingleHolder, role, isCurrent and the class checks
 *   come from RoleAssignment; this class adds the party and the role, typed.
 * - Subclasses add properties (e.g. ResponsiblePartyAssignment,
 *   RelationshipSupplierAssignment); they never encode a role.
 *
 * Validation (proposal 5, § Validation), as ExpressionValidationRules in the .mjson:
 * | V1 | partyMatchesRole          | party is the role's party, or has it in its type chain |
 * | V2 | (mandatory property)      | an assignment must point to a PartyAssignableRole      |
 * | V3 | SQL "single_holder"       | maximum overlapping assignments; above 1: worker check |
 * | V4 | (reported, not a rule)    | minimum                                                |
 * | V5 | assigneeClassAllowed      | assignee class in the role's assigneeDescriptors       |
 * | V6 | assignmentClassAllowed    | assignment class is the role's assignmentDescriptor    |
 * | V7 | rankingRequired + SQL     | ranked roles: ranking set; unique via "unique_ranking" |
 * | V8 | prototypeHasNoAssignments | prototypes have no assignments                         |
 *
 * @class PartyRoleAssignment
 * @extends RoleAssignment
 */
class PartyRoleAssignment extends RoleAssignment {
    static {
        Montage.defineProperties(this.prototype, {
            /** @type {Party} */
            party: { value: undefined },
            /** @type {PartyAssignableRole} */
            partyAssignableRole: { value: undefined },
        });
    }

    /** @type {PartyAssignableRole} */
    get assignableRole() {
        return this.partyAssignableRole;
    }

    /** @type {Party} */
    get heldWith() {
        return this.party;
    }

    /**
     * V1: party is the role's party, or has it in its type chain.
     * @type {boolean}
     */
    get isPartyInRoleTypeChain() {
        return this.isHeldWithInRoleTypeChain;
    }
}

exports.PartyRoleAssignment = PartyRoleAssignment;
// Kept for callers that took it from here; defined in role-assignment.js.
exports.isCurrent = isCurrent;
