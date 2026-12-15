const { ApiError } = require('../middleware/errorHandler');

const POSITIVE_INT_STRING_PATTERN = /^[1-9]\d*$/;

/**
 * Parses and validates a positive integer ID from route params or query filters.
 * @param {unknown} value
 * @param {string} [fieldName]
 * @returns {number}
 */
function parsePositiveInt(value, fieldName = 'id') {
    if (typeof value === 'number') {
        if (Number.isSafeInteger(value) && value > 0) {
            return value;
        }
    } else if (typeof value === 'string') {
        const trimmed = value.trim();
        if (POSITIVE_INT_STRING_PATTERN.test(trimmed)) {
            const parsed = Number(trimmed);
            if (Number.isSafeInteger(parsed) && parsed > 0) {
                return parsed;
            }
        }
    }

    throw new ApiError(400, `Invalid ${fieldName}: must be a positive integer`, {
        code: 'VALIDATION_ERROR',
        details: [{ field: fieldName, message: `${fieldName} must be a positive integer` }]
    });
}

/**
 * Parses an optional non-empty string query parameter.
 * @param {unknown} rawValue
 * @param {string} fieldName
 * @returns {string|undefined}
 */
function parseOptionalStringQuery(rawValue, fieldName) {
    if (rawValue === undefined) {
        return undefined;
    }
    if (typeof rawValue !== 'string' || !rawValue.trim()) {
        throw new ApiError(
            400,
            `Invalid query parameter ${fieldName}: must be a non-empty string`,
            {
                code: 'VALIDATION_ERROR',
                details: [{ field: fieldName, message: `${fieldName} must be a non-empty string` }]
            }
        );
    }
    return rawValue.trim();
}

/**
 * Parses an optional boolean query parameter ('true' / 'false').
 * @param {unknown} rawValue
 * @param {string} fieldName
 * @returns {boolean|undefined}
 */
function parseOptionalBooleanQuery(rawValue, fieldName) {
    if (rawValue === undefined) {
        return undefined;
    }
    if (rawValue === 'true') {
        return true;
    }
    if (rawValue === 'false') {
        return false;
    }
    throw new ApiError(400, `Invalid query parameter ${fieldName}: expected 'true' or 'false'`, {
        code: 'VALIDATION_ERROR',
        details: [{ field: fieldName, message: "must be 'true' or 'false'" }]
    });
}

module.exports = {
    parsePositiveInt,
    parseOptionalStringQuery,
    parseOptionalBooleanQuery
};
