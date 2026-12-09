const { Montage } = require("core/core");
const { DataObject } = require("./data-object");

/**
 * True when `range` contains `date`. An unset range, or an unset end,
 * is open-ended.
 * @param {Range} range
 * @param {Date} date
 * @returns {boolean}
 */
function isCurrent(range, date = new Date()) {
    if (!range) return true;
    if (typeof range.contains === "function") return range.contains(date);
    const { begin, end } = range;
    return (!begin || begin <= date) && (!end || date < end);
}

/**
 * True if `descriptor` is `ancestor` or one of its sub-descriptors.
 */
function isDescriptorOrSubDescriptorOf(descriptor, ancestor) {
    let current = descriptor;
    while (current) {
        if (current === ancestor) return true;
        current = current.parent;
    }
    return false;
}

/**
 * An object's own roles merged along its type chain, keyed by Role: a role
 * defined closer to the object wins. Used by Party (ownPartyAssignableRoles) and
 * Issue (ownAssignableRoles).
 * @param {DataObject} object
 * @param {string} ownPropertyName
 * @returns {AssignableRole[]}
 */
function assignableRolesAlongTypeChain(object, ownPropertyName) {
    const byRole = new Map();
    const seen = new Set();
    let current = object;
    while (current && !seen.has(current)) {
        seen.add(current);
        for (const assignableRole of current[ownPropertyName] || []) {
            if (!byRole.has(assignableRole.role)) byRole.set(assignableRole.role, assignableRole);
        }
        current = current.type;
    }
    return Array.from(byRole.values());
}

/**
 * Current assignments by Role, each list sorted by ranking.
 * @param {RoleAssignment[]} assignments
 * @param {Date} date
 * @returns {Map<Role, RoleAssignment[]>}
 */
function currentAssignmentsByRole(assignments, date = new Date()) {
    const map = new Map();
    for (const assignment of assignments || []) {
        if (!isCurrent(assignment.existenceTimeRange, date)) continue;
        const role = assignment.role;
        if (!map.has(role)) map.set(role, []);
        map.get(role).push(assignment);
    }
    for (const list of map.values()) {
        list.sort((a, b) => (a.ranking ?? Infinity) - (b.ranking ?? Infinity));
    }
    return map;
}

/**
 * Most assignments overlapping at any instant. Ends are exclusive, as in
 * isCurrent: one ending when the next begins doesn't overlap it.
 * @param {RoleAssignment[]} assignments
 * @returns {number}
 */
function maximumOverlap(assignments) {
    const events = [];
    for (const assignment of assignments || []) {
        const range = assignment.existenceTimeRange;
        const begin = range && range.begin ? new Date(range.begin).getTime() : -Infinity;
        const end = range && range.end ? new Date(range.end).getTime() : Infinity;
        events.push([begin, 1], [end, -1]);
    }
    // At the same instant, ends (-1) come before begins (+1).
    events.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    let count = 0;
    let maximum = 0;
    for (const [, delta] of events) {
        count += delta;
        if (count > maximum) maximum = count;
    }
    return maximum;
}

/**
 * Abstract: a party (the assignee) holding an assignable role on an object,
 * for a period.
 *
 * - Not a Party: the row IS the relationship between the assignee and the object.
 * - existenceTimeRange (from DataObject): when it holds; ended, not deleted.
 * - Subclasses declare the object and the role, typed, and return them from
 *   heldWith and assignableRole (PartyRoleAssignment: party,
 *   partyAssignableRole; IssueRoleAssignment: issue, issueAssignableRole). The
 *   checks below then work for all of them; the ExpressionValidationRules
 *   reading them are declared on each subclass's descriptor.
 *
 * As noted in ExpressionValidationRule, related objects (the role, the object,
 * the assignee) must be fetched before the rules run.
 *
 * @class RoleAssignment
 * @extends DataObject
 */
class RoleAssignment extends DataObject {
    static {
        Montage.defineProperties(this.prototype, {
            /** @type {Party} */
            assignee: { value: undefined },
            /** @type {number} */
            ranking: { value: undefined },
            /** @type {boolean} stored copy for a "single_holder" exclusion constraint */
            isSingleHolder: { value: undefined },
        });
    }

    /**
     * The role held. Abstract: subclasses return their typed property.
     * @type {AssignableRole|undefined}
     */
    get assignableRole() {
        return undefined;
    }

    /**
     * The object the role is held with. Abstract: subclasses return their typed property.
     * @type {DataObject|undefined}
     */
    get heldWith() {
        return undefined;
    }

    /**
     * Derived: the assignable role's Role.
     * @type {Role}
     */
    get role() {
        const assignableRole = this.assignableRole;
        return assignableRole ? assignableRole.role : undefined;
    }

    /** @type {boolean} */
    get isCurrent() {
        return isCurrent(this.existenceTimeRange, this.date || new Date());
    }

    /* ------------------------------------------------------------------ */
    /* Read by the subclasses' validation rules                            */
    /* ------------------------------------------------------------------ */

    /**
     * The object the role is held with is the one the role is defined on, or
     * has it in its type chain.
     * @type {boolean}
     */
    get isHeldWithInRoleTypeChain() {
        const assignableRole = this.assignableRole;
        const heldWith = this.heldWith;
        if (!assignableRole || !heldWith) return true;
        const definedOn = assignableRole.definedOn;
        let current = heldWith;
        const seen = new Set();
        while (current && !seen.has(current)) {
            if (current === definedOn) return true;
            seen.add(current);
            current = current.type;
        }
        return false;
    }

    /**
     * The assignee's class is one of the role's assigneeDescriptors
     * (subclasses included), or the role doesn't restrict it.
     * @type {boolean}
     */
    get isAssigneeClassAllowed() {
        const assignableRole = this.assignableRole;
        if (!assignableRole || !this.assignee) return true;
        const allowed = assignableRole.assigneeDescriptors;
        if (!allowed || !allowed.length) return true;
        const descriptor = this.assignee.objectDescriptor;
        return allowed.some((ancestor) => isDescriptorOrSubDescriptorOf(descriptor, ancestor));
    }

    /**
     * This assignment's class is the role's assignmentDescriptor
     * (or a subclass), or the role doesn't restrict it.
     * @type {boolean}
     */
    get isAssignmentClassAllowed() {
        const assignableRole = this.assignableRole;
        if (!assignableRole) return true;
        const required = assignableRole.assignmentDescriptor;
        return !required || isDescriptorOrSubDescriptorOf(this.objectDescriptor, required);
    }
}

exports.RoleAssignment = RoleAssignment;
exports.isCurrent = isCurrent;
exports.isDescriptorOrSubDescriptorOf = isDescriptorOrSubDescriptorOf;
exports.assignableRolesAlongTypeChain = assignableRolesAlongTypeChain;
exports.currentAssignmentsByRole = currentAssignmentsByRole;
exports.maximumOverlap = maximumOverlap;
