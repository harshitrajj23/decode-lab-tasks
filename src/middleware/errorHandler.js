class ApiError extends Error {
    /**
     * Represents an HTTP-aware application error serialized as structured JSON.
     * @param {number} statusCode
     * @param {string} message
     * @param {object} [options]
     * @param {string} [options.code]
     * @param {Array<{field: string, message: string}>} [options.details]
     */
    constructor(statusCode, message, { code = 'API_ERROR', details } = {}) {
        super(message);
        this.name = 'ApiError';
        this.statusCode = statusCode;
        this.code = code;
        if (details && details.length > 0) {
            this.details = details;
        }
    }
}

/**
 * Handles requests to undefined routes with a structured 404 JSON response.
 */
function notFoundHandler(req, res, next) {
    next(
        new ApiError(404, `Route ${req.method} ${req.originalUrl} not found`, {
            code: 'ROUTE_NOT_FOUND'
        })
    );
}

/**
 * Centralized Express error-handling middleware returning consistent JSON errors.
 */
function errorHandler(err, req, res, next) {
    if (res.headersSent) {
        return next(err);
    }

    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
        return res.status(400).json({
            status: 'error',
            error: {
                code: 'INVALID_JSON',
                message: 'Malformed JSON payload in request body'
            }
        });
    }

    if (err instanceof ApiError) {
        const payload = {
            status: 'error',
            error: {
                code: err.code,
                message: err.message
            }
        };
        if (err.details) {
            payload.error.details = err.details;
        }
        return res.status(err.statusCode).json(payload);
    }

    if (process.env.NODE_ENV !== 'test') {
        console.error('[Error]', err);
    }

    return res.status(500).json({
        status: 'error',
        error: {
            code: 'INTERNAL_SERVER_ERROR',
            message: 'An unexpected internal server error occurred'
        }
    });
}

module.exports = {
    ApiError,
    notFoundHandler,
    errorHandler
};
