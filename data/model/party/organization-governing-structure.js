const { Montage } = require("core/core");
const { Organization } = require("./organization");

/**
 * A governance structure of an organization: a body of people, in roles with
 * authority scopes, governing one or more organization nodes.
 *
 * - A board of directors fits exactly: Chair (1..1), Corporate Secretary (1..1),
 *   Directors (N), through roles on its prototype.
 * - Most structures govern one node. Some govern an aspect of several, e.g. a
 *   Maintenance Control Center governing its maintenance organization and the
 *   departments whose assets it maintains (Final MCC: Final Maintenance, Trim,
 *   Chassis). A node can be governed by several structures, each for its own
 *   aspect (Trim: its DCC and Final MCC). The aspect comes from what the
 *   structure is (its type, its pillars), not from the link.
 * - Its parent/child tree (Team CC -> Zone CC -> ...) is distinct from the
 *   governed nodes' tree, welded by governedOrganizations / governingStructures.
 *
 * Storage: governedOrganizations and Organization.governingStructures are a
 * many-to-many, stored as an array of foreign keys on each side (handled in
 * the mapping layer).
 *
 * Validation, as ExpressionValidationRules in the .mjson:
 * - governedOrganizationsRequired: instances govern at least one organization;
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
            /** @type {Organization[]} */
            governedOrganizations: { value: undefined },
        });
    }

    /* Read by the validation rules' criteria */

    /*
     * WARNING: ExpressionValidationRule attaches a failure to the properties its
     * criteria reads that have a property descriptor (_findValidationProperties).
     * The derived properties below have none, so the criteria also read the
     * stored properties the rule is about, e.g.
     * "!parent || !governedOrganizations.length || isParentGoverningAncestor".
     * TODO: once a rule can name its validation properties explicitly in mod,
     * declare them on the rule and simplify the criteria.
     */

    /**
     * Branch coherence: each organization this structure governs has a strict
     * ancestor governed by the parent structure. True when there's nothing to
     * check (no parent structure, or either side governs nothing).
     * Final MCC (Final Maintenance, Trim, Chassis) under the PCC passes: all
     * three are below the plant.
     * @type {boolean}
     */
    get isParentGoverningAncestor() {
        const parent = this.parent;
        const governed = this.governedOrganizations;
        if (!(parent instanceof OrganizationGoverningStructure) || !governed || !governed.length) return true;
        const parentGoverned = parent.governedOrganizations;
        if (!parentGoverned || !parentGoverned.length) return true;
        const targets = new Set(parentGoverned);
        return governed.every((organization) => {
            const seen = new Set();
            for (let ancestor = organization && organization.parent; ancestor && !seen.has(ancestor); ancestor = ancestor.parent) {
                if (targets.has(ancestor)) return true;
                seen.add(ancestor);
            }
            return false;
        });
    }

    /**
     * Whether this structure and another govern at least one organization in
     * common, e.g. the Trim DCC and Final MCC (both govern Trim). Used by
     * issue escalation between peers.
     * @param {OrganizationGoverningStructure} other
     * @returns {boolean}
     */
    sharesGovernedOrganizationWith(other) {
        const mine = this.governedOrganizations;
        const theirs = other && other.governedOrganizations;
        if (!mine || !mine.length || !theirs || !theirs.length) return false;
        const set = new Set(mine);
        return theirs.some((organization) => set.has(organization));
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
