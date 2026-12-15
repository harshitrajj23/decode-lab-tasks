const { ApiError } = require('../middleware/errorHandler');

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

class BaseField {
    constructor(type) {
        this.type = type;
        this._required = true;
        this._hasDefault = false;
        this._defaultValue = undefined;
        this._description = undefined;
        this._example = undefined;
    }

    optional() {
        const clone = this._clone();
        clone._required = false;
        return clone;
    }

    default(value) {
        const clone = this._clone();
        clone._required = false;
        clone._hasDefault = true;
        clone._defaultValue = value;
        return clone;
    }

    describe(description) {
        const clone = this._clone();
        clone._description = description;
        return clone;
    }

    example(example) {
        const clone = this._clone();
        clone._example = example;
        return clone;
    }

    _clone() {
        return Object.assign(Object.create(Object.getPrototypeOf(this)), this);
    }

    _applyOpenApiMeta(schema) {
        if (this._description !== undefined) {
            schema.description = this._description;
        }
        if (this._example !== undefined) {
            schema.example = this._example;
        }
        if (this._hasDefault) {
            schema.default = this._defaultValue;
        }
        return schema;
    }
}

class StringField extends BaseField {
    constructor(opts = {}) {
        super('string');
        this._min = opts.min ?? 1;
        this._max = opts.max ?? 255;
        this._format = opts.format;
        this._enum = opts.enum;
        this._trim = opts.trim ?? true;
        this._lowercase = opts.lowercase ?? false;
    }

    validate(value, field, errors) {
        if (typeof value !== 'string') {
            errors.push({ field, message: `${field} must be a string` });
            return undefined;
        }

        let normalized = this._trim ? value.trim() : value;
        if (this._lowercase) {
            normalized = normalized.toLowerCase();
        }

        if (normalized.length < this._min || normalized.length > this._max) {
            errors.push({
                field,
                message: `${field} must be between ${this._min} and ${this._max} characters`
            });
            return undefined;
        }

        if (this._format === 'email' && !EMAIL_PATTERN.test(normalized)) {
            errors.push({ field, message: `${field} must be a valid email address` });
            return undefined;
        }

        if (this._enum && !this._enum.includes(normalized)) {
            errors.push({
                field,
                message: `${field} must be one of: ${this._enum.join(', ')}`
            });
            return undefined;
        }

        return normalized;
    }

    toOpenApi() {
        const schema = {
            type: 'string',
            minLength: this._min,
            maxLength: this._max
        };
        if (this._format) {
            schema.format = this._format;
        }
        if (this._enum) {
            schema.enum = [...this._enum];
        }
        return this._applyOpenApiMeta(schema);
    }
}

class NumberField extends BaseField {
    constructor(opts = {}) {
        super(opts.integer ? 'integer' : 'number');
        this._integer = Boolean(opts.integer);
        this._min = opts.min;
        this._exclusiveMin = opts.exclusiveMin;
        this._precision = opts.precision;
    }

    validate(value, field, errors) {
        if (typeof value !== 'number' || !Number.isFinite(value)) {
            errors.push({
                field,
                message: `${field} must be a valid ${this._integer ? 'integer' : 'number'}`
            });
            return undefined;
        }

        if (this._integer && !Number.isSafeInteger(value)) {
            errors.push({ field, message: `${field} must be an integer` });
            return undefined;
        }

        if (this._min !== undefined && value < this._min) {
            errors.push({ field, message: `${field} must be at least ${this._min}` });
            return undefined;
        }

        if (this._exclusiveMin !== undefined && value <= this._exclusiveMin) {
            errors.push({ field, message: `${field} must be greater than ${this._exclusiveMin}` });
            return undefined;
        }

        return this._precision !== undefined ? Number(value.toFixed(this._precision)) : value;
    }

    toOpenApi() {
        const schema = { type: this.type };
        if (this._min !== undefined) {
            schema.minimum = this._min;
        }
        if (this._exclusiveMin !== undefined) {
            schema.exclusiveMinimum = this._exclusiveMin;
        }
        return this._applyOpenApiMeta(schema);
    }
}

class BooleanField extends BaseField {
    constructor() {
        super('boolean');
    }

    validate(value, field, errors) {
        if (typeof value !== 'boolean') {
            errors.push({ field, message: `${field} must be a boolean` });
            return undefined;
        }
        return value;
    }

    toOpenApi() {
        return this._applyOpenApiMeta({ type: 'boolean' });
    }
}

class ObjectSchema {
    constructor(shape, { title } = {}) {
        this.shape = shape;
        this.title = title;
    }

    /**
     * Validates a raw request body against the declarative schema or throws 400 ApiError.
     * @param {unknown} rawBody
     * @param {string} [errorMessage]
     * @returns {Record<string, any>}
     */
    parse(rawBody, errorMessage = 'Request validation failed') {
        if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
            throw new ApiError(
                400,
                'Request body must be a valid JSON object with Content-Type: application/json',
                { code: 'INVALID_BODY' }
            );
        }

        const errors = [];
        const output = {};

        for (const [field, validator] of Object.entries(this.shape)) {
            const rawValue = rawBody[field];
            if (rawValue === undefined) {
                if (validator._hasDefault) {
                    output[field] = validator._defaultValue;
                } else if (validator._required) {
                    errors.push({ field, message: `${field} is required` });
                }
                continue;
            }

            const parsed = validator.validate(rawValue, field, errors);
            if (parsed !== undefined) {
                output[field] = parsed;
            }
        }

        if (errors.length > 0) {
            throw new ApiError(400, errorMessage, {
                code: 'VALIDATION_ERROR',
                details: errors
            });
        }

        return output;
    }

    toOpenApi() {
        const properties = {};
        const required = [];

        for (const [field, validator] of Object.entries(this.shape)) {
            properties[field] = validator.toOpenApi();
            if (validator._required) {
                required.push(field);
            }
        }

        const schema = {
            type: 'object',
            properties
        };
        if (required.length > 0) {
            schema.required = required;
        }
        return schema;
    }
}

const s = {
    string: (opts) => new StringField(opts),
    number: (opts) => new NumberField(opts),
    integer: (opts) => new NumberField({ ...opts, integer: true }),
    boolean: () => new BooleanField(),
    object: (shape, opts) => new ObjectSchema(shape, opts)
};

module.exports = {
    s
};
