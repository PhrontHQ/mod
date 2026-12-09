const { Montage } = require("core/core");
const { AssignableRole } = require("../assignable-role");

/**
 * A role that parties can hold with a party.
 *
 * Everything about holding the role (participantCardinalityRange, isRanked,
 * assignmentDescriptor, assigneeDescriptors, rules, and their fallback to
 * `type`) comes from AssignableRole. This class adds what it's defined on:
 * a party, a prototype ("Pillar Owner" on the Pillar prototype) or one
 * instance (Party.assignableRoles: the closest definition wins).
 *
 * @class PartyAssignableRole
 * @extends AssignableRole
 */
class PartyAssignableRole extends AssignableRole {
    static {
        Montage.defineProperties(this.prototype, {
            /** @type {Party} */
            party: { value: undefined },
            /** @type {PartyAssignableRole} */
            type: { value: undefined },
            /** @type {PartyRoleAssignment[]} */
            assignments: { value: undefined },
        });
    }

    /** @type {Party} */
    get definedOn() {
        return this.party;
    }
}

exports.PartyAssignableRole = PartyAssignableRole;
