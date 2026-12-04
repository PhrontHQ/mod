const ValidationRule = require("../meta/validation-rule").ValidationRule;
/**
 * Represents a single validation failure.
 * This object is created when a ValidationRule fails.
 */
exports.ValidationError = class ValidationError {
    /**
     * Initializes the ValidationError instance.
     * @param {string} message The user-facing error message.
     * @param {ValidationRule} rule The rule instance that generated the error.
     * @returns {ValidationError} Returns this instance for chaining.
     */
    initWithMessageAndRule(message, rule) {
        if (!message || typeof message !== "string") {
            throw new Error("ValidationError requires a 'message' string.");
        }

        if (!rule) {
            throw new Error("ValidationError requires a 'rule' object.");
        }

        this.message = message;
        this.rule = rule;
        return this;
    }

    /**
     * The severity of the rule that failed: "error" or "warning".
     * @type {string}
     */
    get severity() {
        return (this.rule && this.rule.severity) || ValidationRule.Severity.Error;
    }

    /**
     * True when the failure shouldn't prevent saving.
     * @type {boolean}
     */
    get isWarning() {
        return this.severity === ValidationRule.Severity.Warning;
    }
};
