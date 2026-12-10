/**
 * @deprecated Renamed PartyRoleAssignment (./party-role-assignment). Kept so
 * existing require()s keep working; remove once none are left. There's no
 * .mjson at this path anymore: descriptors must reference
 * ./party-role-assignment.mjson.
 */
const { PartyRoleAssignment, isCurrent } = require("./party-role-assignment");

exports.RelationshipRoleAssignment = PartyRoleAssignment;
exports.isCurrent = isCurrent;
