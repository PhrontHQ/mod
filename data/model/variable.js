var Intangible = require("./party/intangible").Intangible;
    deprecate = require("core/deprecate");


/**
 * @class Variable
 * @extends DataObject
 * 
 * A named value, either stored or reached by evaluating valueExpression on
 * valueExpressionScope.
 *
 * - identifier: stable, code-friendly name used in expressions ("hoursWorked")
 * - name: user-facing, localizable name ("Hours worked")
 * - displayName: deprecated, use name

 */

/*
    TODO: Add variables
*/

exports.Variable = Intangible.specialize(/** @lends Variable.prototype */ {
    constructor: {
        value: function Variable() {
            this.super();
            return this;
        }
    },

    name: {
        value: undefined
    },
    /**
     * @deprecated use name
     */
    displayName: {
        get: function() {
            deprecate.deprecationWarning("displayName", "name");
            return this.name;
        },
        set: function(value) {
            deprecate.deprecationWarning("displayName", "name");
            this.name = value;
        }
    },
    type: {
        value: undefined
    },
    valueExpression: {
        value: undefined
    },
    valueExpressionScope: {
        value: undefined
    }
});
