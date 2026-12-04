const parse = require("core/frb/parse");

/**
 * Helpers reading FRB syntax trees, used by the derived properties that the
 * performance model's validation rules read.
 */

/**
 * @param {string} expression
 * @returns {string|null} the parse error message, or null if it parses
 */
function syntaxError(expression) {
    if (typeof expression !== "string") return "not an expression";
    try {
        parse(expression);
        return null;
    } catch (error) {
        return error.message;
    }
}

/**
 * @returns {Object|undefined} the syntax tree, or undefined if it doesn't parse
 */
function syntaxOrUndefined(expression) {
    try {
        return typeof expression === "string" ? parse(expression) : undefined;
    } catch (error) {
        return undefined;
    }
}

/**
 * @param {{"<-": string}|string} rule a variable mapping rule
 * @returns {string|undefined}
 */
function mappingExpression(rule) {
    return typeof rule === "string" ? rule : rule && rule["<-"];
}

/**
 * Identifiers read as `variableValues.<identifier>`.
 */
function variableReferences(syntax, found = []) {
    if (!syntax || typeof syntax !== "object") return found;
    const [object, key] = syntax.args || [];
    if (
        syntax.type === "property" &&
        object && object.type === "property" &&
        object.args && object.args[0] && object.args[0].type === "value" &&
        object.args[1] && object.args[1].value === "variableValues" &&
        key && key.type === "literal"
    ) {
        found.push(key.value);
        return found;
    }
    (syntax.args || []).forEach((arg) => variableReferences(arg, found));
    return found;
}

/**
 * Parameter names read as `$name`.
 */
function parameterReferences(syntax, found = new Set()) {
    if (!syntax || typeof syntax !== "object") return found;
    const [object, key] = syntax.args || [];
    if (syntax.type === "property" && object && object.type === "parameters" && key && key.type === "literal") {
        found.add(key.value);
    }
    (syntax.args || []).forEach((arg) => parameterReferences(arg, found));
    return found;
}

/**
 * Groups of operands added or subtracted together (`+`, `-`).
 */
function additiveGroups(syntax, groups = []) {
    if (!syntax || typeof syntax !== "object") return groups;
    if (syntax.type === "add" || syntax.type === "sub") {
        const group = [];
        const collect = (node) => {
            if (node && (node.type === "add" || node.type === "sub")) node.args.forEach(collect);
            else group.push(node);
        };
        collect(syntax);
        groups.push(group);
        group.forEach((node) => additiveGroups(node, groups));
        return groups;
    }
    (syntax.args || []).forEach((arg) => additiveGroups(arg, groups));
    return groups;
}

exports.syntaxError = syntaxError;
exports.syntaxOrUndefined = syntaxOrUndefined;
exports.mappingExpression = mappingExpression;
exports.variableReferences = variableReferences;
exports.parameterReferences = parameterReferences;
exports.additiveGroups = additiveGroups;
