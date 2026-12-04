const { ValidationError } = require("core/error/validation-error");
const { ValidationRule } = require("./validation-rule");
const { Montage } = require("../core");

/**
 * A concrete validation rule that validates a data instance against a given
 * string expression from a `Criteria` object.
 *
 * @class ExpressionValidationRule
 * @extends ValidationRule
 */
exports.ExpressionValidationRule = class ExpressionValidationRule extends ValidationRule {
    static {
        Montage.defineProperties(this.prototype, {
            _criteria: { value: null },
        });
    }

    /**
     * The `Criteria` object containing the expression to be evaluated for this
     * validation rule.
     * @type {Criteria}
     */
    get criteria() {
        return this._criteria;
    }

    set criteria(value) {
        this._criteria = value;
    }

    /**
     * An array of property names that this validation rule depends on.
     * @override
     * @type {Array<string>}
     */
    get validationProperties() {
        if (this._validationProperties) return this._validationProperties;

        // Cache the result for future calls.
        this._validationProperties = this._findValidationProperties();
        return this._validationProperties;
    }

    /**
     * @override
     * @type {Array<string>}
     */
    set validationProperties(value) {
        // Read-only, do nothing.
        // TODO: accept explicitly declared validation properties (see _findValidationProperties).
    }

    /**
     * Serializes the expression validation rule
     * @param {Serializer} serializer - The serializer instance.
     */
    serializeSelf(serializer) {
        super.serializeSelf(serializer);
        serializer.setProperty("criteria", this._criteria, "reference");
        serializer.setAllValues();
    }

    /**
     * Deserializes the expression validation rule
     * @param {Deserializer} deserializer - The deserializer instance.
     */
    deserializeSelf(deserializer) {
        super.deserializeSelf(deserializer);
        this._criteria = deserializer.getProperty("criteria");
    }

    /**
     * Evaluates the criteria expression against the data instance.
     * @override
     * @async
     * @param {object} dataInstance - The data object instance to validate.
     * @returns {Promise<ValidationError|null>} A Promise that resolves to a
     * `ValidationError` object if the expression is falsy, or `null` if it is truthy.
     * NOTE: we use Promise here to be ready for future async criteria evaluations.
     */
    evaluateRule(dataInstance) {
        try {
            /*
                TODO: FIXME
                properties/Relationships involved in the criteria's expression may not have been fetched yet 
                but evaluateRule evaluates the criteria synchronously, so an expression like:

                    partyPerformanceIndicator.performanceIndicator.unit 

                reads undefined if it isn't fetched. The rule then fails when it shouldn't, or passes because of a == null guard. 

                Since evaluateRule is already async, it could fetch the criteria's paths before evaluating.

                Or this should be done automatically at the criteria level as this is a problem anytime a criteria would be evaluated.

                Another option would be to evaluate the criteria inside the database directly if it's an option, avoiding the fetch of
                costly intermediate data we may not directly need in the process evalutating the criteria.
            */

            const isValid = this.criteria.evaluate(dataInstance);

            if (!isValid) {
                // Rule failed, return the error object.
                const error = new ValidationError().initWithMessageAndRule(this.message, this);
                return Promise.resolve(error);
            }

            // Rule passed.
            return Promise.resolve(null);
        } catch (error) {
            console.error(`Error evaluating expression for rule "${this.name}": ${this.criteria.expression}`, error);
            // An expression that throws an error is a developer mistake; treat as passing.
            return Promise.resolve(null);
        }
    }

    /**
     * Finds the list of property names that this validation rule depends on.
     *
     * WARNING: only properties that have a property descriptor on the owner are
     * kept. A criteria that delegates its logic to a derived property without a
     * descriptor (e.g. "formulaSyntaxError == null") yields no validation
     * property, so its failure isn't attached to any property. Until the TODO
     * below is done, such criteria must also read the stored property the rule
     * is about, e.g. "!formula || formulaSyntaxError == null".
     *
     * TODO: let a rule declare its validation properties explicitly (e.g. a
     * "validationProperties" value in the .mjson, honored by the setter above),
     * and fall back to the criteria's properties only when none are declared.
     *
     * @returns {Array<string>} An array of property names.
     */
    _findValidationProperties() {
        // Get the list of qualified properties from the criteria.
        // FIXME: does not work as expected, the entire path is parsed, e.g. "address.city"
        // and return ["address", "city"]. It should return ["address"]
        const qualifiedProperties = this.criteria?.qualifiedProperties || [];

        return qualifiedProperties.filter((property) => {
            return this.owner.propertyDescriptorNames.includes(property);
        });
    }
};
