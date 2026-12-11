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
 * - parentGovernsAncestor: branch coherence (below);
 * - parentLevelAbove: the parent's level is above this one's, any distance
 *   (below).
 *
 * Levels: level prototypes (e.g. Team, Zone, Department, Plant, Business
 * Control Centers, bottom up) are ordered by their own `parent` links: a level
 * prototype's parent is the level above. An instance's level is the closest
 * prototype in its type chain that is part of such a chain.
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

    /**
     * The closest prototype in this structure's type chain that is a level:
     * it has a parent level, or is the parent of one. Undefined when its
     * prototypes aren't ordered into levels.
     * @type {OrganizationGoverningStructure|undefined}
     */
    get level() {
        const seen = new Set();
        for (let type = this.type; type && !seen.has(type); type = type.type) {
            if (type.parent || (type.suborganizations && type.suborganizations.length)) return type;
            seen.add(type);
        }
        return undefined;
    }

    /**
     * The parent's level is above this structure's level, at any distance,
     * so a level can be skipped. True when there's nothing to check (no
     * parent, or levels unknown on either side).
     * @type {boolean}
     */
    get isParentLevelAbove() {
        const parent = this.parent;
        if (!(parent instanceof OrganizationGoverningStructure)) return true;
        const level = this.level;
        const parentLevel = parent.level;
        if (!level || !parentLevel) return true;
        const seen = new Set();
        for (let above = level.parent; above && !seen.has(above); above = above.parent) {
            if (above === parentLevel) return true;
            seen.add(above);
        }
        return false;
    }
}

exports.OrganizationGoverningStructure = OrganizationGoverningStructure;
