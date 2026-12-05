const { Montage } = require("core/core");
const { Organization } = require("./organization");

/**
 * A governance structure of an organization: a body of people, in roles with
 * authority scopes, governing exactly one organization node.
 *
 * - A board of directors fits exactly: Chair (1..1), Corporate Secretary (1..1),
 *   Directors (N), through RelationshipRoles on its prototype.
 * - Its parent/child tree (Team CC -> Zone CC -> ...) is distinct from the
 *   governed nodes' tree, welded by governingStructure / governedOrganization.
 *
 * Validation, as ExpressionValidationRules in the .mjson:
 * - governedOrganizationRequired: instances govern exactly one organization;
 * - parentGovernsAncestor: branch coherence (below).
 *
 * @class OrganizationGoverningStructure
 * @extends Organization
 */
class OrganizationGoverningStructure extends Organization {
    static {
        Montage.defineProperties(this.prototype, {
            /** @type {Organization} */
            governedOrganization: { value: undefined },
        });
    }

    /* Read by the validation rules' criteria */

    /*
     * WARNING: ExpressionValidationRule attaches a failure to the properties its
     * criteria reads that have a property descriptor (_findValidationProperties).
     * The derived property below has none, so the criteria also reads the stored
     * properties the rule is about: "!parent || !governedOrganization || isParentGoverningAncestor".
     * TODO: once a rule can name its validation properties explicitly in mod,
     * declare them on the rule and simplify the criteria.
     */

    /**
     * Branch coherence: the parent governing structure governs an ancestor of
     * this structure's governedOrganization. True when there's nothing to check.
     * @type {boolean}
     */
    get isParentGoverningAncestor() {
        const parent = this.parent;
        const governed = this.governedOrganization;
        if (!(parent instanceof OrganizationGoverningStructure) || !governed || !parent.governedOrganization) return true;
        let ancestor = governed.parent;
        while (ancestor) {
            if (ancestor === parent.governedOrganization) return true;
            ancestor = ancestor.parent;
        }
        return false;
    }
}

exports.OrganizationGoverningStructure = OrganizationGoverningStructure;
