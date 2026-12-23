const { Montage } = require("core/core");
const DataObject = require("../data-object").DataObject;
const { assignableRolesAlongTypeChain, currentAssignmentsByRole } = require("../role-assignment");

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
             * Key performance indicators defined on this party itself. Usually
             * on a type (the "Safety" pillar); on an instance, only what it
             * adds or overrides.
             * @type {PartyPerformanceIndicator[]}
             * @public
             */
            ownKeyPerformanceIndicators: { value: undefined },

            /**
             * The party's board: ownKeyPerformanceIndicators merged along the
             * type chain, keyed by performance indicator. One defined closer to
             * the instance replaces the inherited one entirely.
             * WARNING: reads ownKeyPerformanceIndicators as they are along the
             * type chain; they must be fetched first.
             * TODO: take care of that at the descriptor level, with FRB's traverse operator.
             * @type {PartyPerformanceIndicator[]}
             * @public
             */
            keyPerformanceIndicators: {
                get: function () {
                    const byPerformanceIndicator = new Map();
                    const visitedParties = new Set();
                    let aParty = this;
                    while (aParty && !visitedParties.has(aParty)) {
                        visitedParties.add(aParty);
                        if (aParty.ownKeyPerformanceIndicators) {
                            for (const aPartyPerformanceIndicator of aParty.ownKeyPerformanceIndicators) {
                                const performanceIndicator = aPartyPerformanceIndicator.performanceIndicator;
                                if (!byPerformanceIndicator.has(performanceIndicator)) {
                                    byPerformanceIndicator.set(performanceIndicator, aPartyPerformanceIndicator);
                                }
                            }
                        }
                        aParty = aParty.type;
                    }
                    return Array.from(byPerformanceIndicator.values());
                }
            },

            /**
             * Measurements whose subject is this party.
             * @type {PartyPerformanceIndicatorMeasurement[]}
             * @public
             */
            performanceIndicatorMeasurements: { value: undefined },

            /**
             * Roles defined on this party itself.
             * @type {PartyAssignableRole[]}
             */
            ownPartyAssignableRoles: {
                value: undefined
            },

            /**
             * Assignments whose party is this one (who holds roles with me).
             * @type {PartyRoleAssignment[]}
             */
            roleHolders: {
                value: undefined
            },

            /**
             * Assignments where this party is the assignee (roles I hold).
             * @type {PartyRoleAssignment[]}
             */
            heldRoles: {
                value: undefined
            },

            /**
             * ownPartyAssignableRoles merged along the type chain, keyed by role:
             * a role defined closer to the instance wins. Same helper as Issue's.
             * WARNING: reads ownPartyAssignableRoles as they are along the type chain;
             * they must be fetched first.
             * TODO: take care of that at the descriptor level, with FRB's traverse operator.
             * @type {PartyAssignableRole[]}
             */
            assignableRoles: {
                get: function () {
                    return assignableRolesAlongTypeChain(this, "ownPartyAssignableRoles");
                }
            },

            /**
             * Current role holders by Role, sorted by ranking. "Current": the
             * assignment's existenceTimeRange contains the current date.
             * WARNING: roleHolders must be fetched first.
             * @type {Map<Role, PartyRoleAssignment[]>}
             */
            roleHoldersByRole: {
                get: function () {
                    if (this.roleHolders === undefined) {
                        console.warn("FIX roleHoldersByRole not pre-fetching propertly this.roleHolders first if needed");
                    }
                    return currentAssignmentsByRole(this.roleHolders, this.date || new Date());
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
     * keyPerformanceIndicators sorted by `order`, a number. Those without one come last.
     * @type {PartyPerformanceIndicator[]}
     */
    get sortedKeyPerformanceIndicators() {
        // keyPerformanceIndicators returns a new array each time, so it's safe to sort in place.
        return this.keyPerformanceIndicators.sort((a, b) => {
            const aOrder = a.order ?? Infinity;
            const bOrder = b.order ?? Infinity;
            return aOrder < bOrder ? -1 : aOrder > bOrder ? 1 : 0;
        });
    }
};
