var Party = require("./party").Party;

/**
 * @class Organization
 * @extends Party
 */


 /*

 TODO: add timeRanges to model Operating Hours	Operating hours	Specifies a time zone and associated time slots for a branch or office location.

 There could be a morningOperationTimeRange,
 A range of "days" can have an array of ranges of operating hours

 That should give us enough flexibility

 */

/** @returns {boolean} */
const isNonEmptyList = (value) => Array.isArray(value) && value.length > 0;


exports.Organization = Party.specialize(/** @lends Organization.prototype */ {
    constructor: {
        value: function Organization() {
            this.super();
            return this;
        }
    },
    parent: {
        value: undefined
    },
    suborganizations: {
        value: undefined
    },
    tags: {
        value: undefined
    },
    mainContact: {
        value: undefined
    },
    userPools: {
        value: undefined
    },
    applications: {
        value: undefined
    },

    /**
     * The governance body of this node (0..1).
     * @type {OrganizationGoverningStructure}
     */
    governingStructures: {
        value: undefined
    },

    /*
     * identityProviders is declared in mod (data/model/party/organization.mjson),
     * stored, with no accessor there. Here, reading it returns this
     * organization's own providers (_identityProviders) if it has any, else its
     * parent's, up the parent chain (rule 4: provisioning is inherited through
     * the org parent chain, not through type). Setting it sets this
     * organization's own.
     *
     * WARNING: this changes what mod's identityProviders means. Code in mod that
     * reads it now also gets inherited providers. Not checked against mod's callers.
     *
     * WARNING: mod's DataTrigger stores the value in _identityProviders and calls
     * this accessor, but compares, and puts in its ChangeEvent, what the getter
     * returns, not _identityProviders (DataTrigger._setValue). It first
     * initializes _identityProviders to [], which counts as unset here. While the
     * list is inherited:
     * - code that adds to it in place (push, splice, mod's inverse bookkeeping
     *   from IdentityProvider.ownerOrganization) changes the parent's list;
     * - the trigger observes the parent's list as this organization's.
     * Assign a new list instead (identityProviders = [...identityProviders, provider]).
     * Also, before this organization's own providers are fetched, the parent's
     * are returned. An organization can't opt out of its parent's providers.
     * TODO: have DataTrigger compare and report the stored value when a class
     * defines its own accessors, not observe a collection it doesn't store, and
     * check which value saving writes (proposal 6, § 6.12).
     *
     * @type {IdentityProvider[]}
     */
    identityProviders: {
        get: function () {
            const own = this._identityProviders;
            if (isNonEmptyList(own)) return own;
            const inherited = this.parent ? this.parent.identityProviders : undefined;
            return isNonEmptyList(inherited) ? inherited : own;
        },
        set: function (value) {
            this._identityProviders = value;
        }
    },

    /*
        Partial because temporary
    */
    deserializeSelf: {
        value: function(deserializer) {
            this.super(deserializer);

            var value;
            value = deserializer.getProperty("name");
            if (value !== void 0) {
                this.name = value;
            }

            value = deserializer.getProperty("identifier");
            if (value !== void 0) {
                this.identifier = value;
            }

        }
    }

});
