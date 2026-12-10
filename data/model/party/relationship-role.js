/**
 * @deprecated Renamed PartyAssignableRole (./party-assignable-role). Kept so
 * existing require()s keep working; remove once none are left. There's no
 * .mjson at this path anymore: descriptors must reference
 * ./party-assignable-role.mjson.
 */
const { PartyAssignableRole } = require("./party-assignable-role");

exports.RelationshipRole = PartyAssignableRole;
