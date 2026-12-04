const { Montage } = require("core/core");
const { Variable } = require("./variable");
const { syntaxError } = require("./performance-indicator-expressions");

/**
 * A named input of a performance indicator.
 *
 * Inherited from Variable:
 * - identifier: used in expressions ("hoursWorked"), and as the key in a
 *   measurement's variableValues;
 * - name: user-facing ("Hours worked");
 * - valueExpression: when set, evaluated with the measurement as source, e.g.
 *   "subject.timesheets.filter{^measuredTimeRange.contains(timeRange)}.map{hours}.sum()"
 *   (timesheets aren't modelled yet; timeRange is the timesheet's).
 *   valueExpressionScope isn't used: the scope is each measurement.
 *
 * Without valueExpression, the value is entered or imported.
 *
 * @class PerformanceIndicatorVariable
 * @extends Variable
 */
class PerformanceIndicatorVariable extends Variable {
    static {
        Montage.defineProperties(this.prototype, {
            /** @type {PerformanceIndicator} */
            performanceIndicator: { value: undefined },
            /** @type {Quantity} a quantity type */
            quantityType: { value: undefined },
            /** @type {Unit[]} */
            ownSupportedUnits: { value: undefined },
        });
    }

    /** @type {Unit[]} */
    get supportedUnits() {
        if (this.ownSupportedUnits && this.ownSupportedUnits.length) return this.ownSupportedUnits;
        return this.quantityType ? this.quantityType.possibleUnits : [];
    }

    /**
     * Unit of plain numbers returned by valueExpression.
     * @type {Unit|undefined}
     */
    get defaultUnit() {
        return this.supportedUnits[0] || (this.quantityType && this.quantityType.canonicalUnit);
    }

    /**
     * True when the value is entered or imported rather than reached.
     * @type {boolean}
     */
    get isEntered() {
        return !this.valueExpression;
    }

    /* Read by the validation rules' criteria */

    /*
     * WARNING: ExpressionValidationRule attaches a failure to the properties its
     * criteria reads that have a property descriptor (_findValidationProperties).
     * The derived properties below have none, so each criteria also reads the
     * stored property the rule is about, e.g. "!formula || formulaSyntaxError == null".
     * TODO: once a rule can name its validation properties explicitly in mod,
     * declare them on the rules and simplify the criteria.
     */

    /** @type {string|null} */
    get valueExpressionSyntaxError() {
        return this.valueExpression ? syntaxError(this.valueExpression) : null;
    }

    /** @type {Unit[]} */
    get unsupportedOwnUnits() {
        const possible = this.quantityType ? this.quantityType.possibleUnits : [];
        if (!possible.length) return [];
        return (this.ownSupportedUnits || []).filter((unit) => !possible.includes(unit));
    }
}

exports.PerformanceIndicatorVariable = PerformanceIndicatorVariable;
