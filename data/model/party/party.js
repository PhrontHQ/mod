const { Montage } = require("core/core");
const DataObject = require("../data-object").DataObject;

/**
 * Represents a party, which can be an individual, organization, or group.
 * @class Party
 * @extends DataObject
 */
exports.Party = class Party extends DataObject {
    static {
        Montage.defineProperties(this.prototype, {
            /**
             * The primary name of the party.
             * @type {string}
             * @public
             */
            name: { value: undefined },

            /**
             * An array of alternative names for the party.
             * @type {string[]}
             * @public
             */
            aliases: { value: undefined },

            /**
             * An array of postal addresses associated with the party.
             * @type {PartyPostalAddressDescriptor[]}
             */
            postalAddresses: { value: undefined },

            /**
             * An array of email addresses associated with the party.
             * @type {PartyEmailAddressDescriptor[]}
             * @public
             */
            emailAddresses: { value: undefined },

            /**
             * An array of phone numbers associated with the party.
             * @type {PartyPhoneNumberDescriptor[]}
             * @public
             */
            phoneNumbers: { value: undefined },

            /**
             * An array of SMS numbers associated with the party.
             * @type {PartySmsNumberDescriptor[]}
             * @public
             */
            smsNumbers: { value: undefined },

            /**
             * An array of instant message addresses associated with the party.
             * @type {PartyInstantMessageAddressDescriptor[]}
             * @public
             */
            instantMessageAddresses: { value: undefined },

            /**
             * An array of URL addresses associated with the party.
             * @type {URL[]}
             * @public
             */
            urlAddresses: { value: undefined },

            /**
             * An array of contact forms associated with the party.
             * @type {PartyContactFormDescriptor[]}
             * @public
             */
            contactForms: { value: undefined },

            /**
             * An array of images associated with the party.
             * @type {ImageDescriptor[]}
             * @public
             */
            images: { value: undefined },
            
            /**
             * @property {Profile[]}
             * @public
             */
            profiles: { value: undefined },

            /**
             * The party's board: the performance indicators it treats as key.
             * @type {PartyPerformanceIndicator[]}
             * @public
             */
            keyPerformanceIndicators: { value: undefined },

            /**
             * Measurements whose subject is this party.
             * @type {PartyPerformanceIndicatorMeasurement[]}
             * @public
             */
            performanceIndicatorMeasurements: { value: undefined },

            /**
             * Roles defined on this party itself.
             * @type {RelationshipRole[]}
             */
            ownRelationshipRoles: {
                value: undefined
            },

            /**
             * Assignments whose party is this one (who holds roles with me).
             * @type {RelationshipRoleAssignment[]}
             */
            roleHolders: {
                value: undefined
            },

            /**
             * Assignments where this party is the assignee (roles I hold).
             * @type {RelationshipRoleAssignment[]}
             */
            heldRoles: {
                value: undefined
            },

            /**
             * WARNING FIX ME TODO: NOT TESTED Not taking into account that if ownRelationshipRoles
             * hasn't already beem fetched, this logic wouldn't work.
             * WE NEED TO TAKE CARE OF THAT AT THE DESCRIPTOR LEVEL USING THE NEW TRAVERSE OPERATOR
             * IN FRB
             * ownRelationshipRoles merged along the type chain, keyed by role:
             * a role defined closer to the instance wins.
             * @type {RelationshipRole[]}
             */
            relationshipRoles: {
                get: function () {
                    const byRole = new Map();
                    let current = this;
                    while (current) {
                        const roles = current.ownRelationshipRoles;
                        if (roles !== undefined ) {
                            for (const relationshipRole of roles) {
                                if (!byRole.has(relationshipRole.role)) byRole.set(relationshipRole.role, relationshipRole);
                            }
                        } else {
                            console.warning("FIX relationshipRoles not pre-fetching propertly ownRelationshipRoles");
                        }
                        current = current.type;
                    }
                    return Array.from(byRole.values());
                }
            },

            /**
             * WARNING FIX ME TODO: NOT TESTED Not taking into account that if roleHolders
             * hasn't already beem fetched, this logic wouldn't work.
             * Current role holders by Role, sorted by ranking.
             * "Current" means the assignment's existenceTimeRange contains now.
             * @type {Map<Role, RelationshipRoleAssignment[]>}
             */
            roleHoldersByRole: {
                get: function () {
                    const map = new Map();
                    const now = this.date || new Date();
                    if(this.roleHolders === undefined) {
                        console.warning("FIX roleHoldersByRole not pre-fetching propertly this.roleHolders first if needed");
                    }
                    for (const assignment of this.roleHolders || []) {
                        if (!isCurrent(assignment.existenceTimeRange, now)) continue;
                        const role = assignment.role;
                        if (!map.has(role)) map.set(role, []);
                        map.get(role).push(assignment);
                    }
                    for (const assignments of map.values()) {
                        assignments.sort((a, b) => (a.ranking ?? Infinity) - (b.ranking ?? Infinity));
                    }
                    return map;
                }
            },

            /**
             * Current assignees by Role, sorted by ranking.
             * WARNING FIX ME TODO: NOT TESTED: if this structure is modified, it's not going to 
             * carry those changes to be stored and if the underlying structure is changed, it's mot
             * going to be accurate anymore
             * @type {Map<Role, Party[]>}
             */
            assigneesByRole: {
                get: function () {
                    const map = new Map();
                    for (const [role, assignments] of this.roleHoldersByRole) {
                        map.set(role, assignments.map((assignment) => assignment.assignee));
                    }
                    return map;
                }
            }

        });
    }

    /**
     * keyPerformanceIndicators sorted by `order` (fractional indexing strings).
     * @type {PartyPerformanceIndicator[]}
     */
    get sortedKeyPerformanceIndicators() {
        return (this.keyPerformanceIndicators || []).slice().sort((a, b) =>
            a.order < b.order ? -1 : a.order > b.order ? 1 : 0
        );
    }
};
