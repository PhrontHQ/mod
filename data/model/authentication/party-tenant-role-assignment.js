/**
 * @module mod/data/model/authentication/party-tenant-role-assignment
 */
const PartyRoleAssignment = require("../party/party-role-assignment").PartyRoleAssignment;
const Montage = require("../../../core/core").Montage;

/**
 * @class PartyTenantRoleAssignment
 * @extends PartyRoleAssignment
 */
exports.PartyTenantRoleAssignment = class PartyTenantRoleAssignment extends PartyRoleAssignment {
    static {
        Montage.defineProperties(this.prototype, {
            tenantUniqueId: {
                value: undefined,
            },
        });
    }
};
