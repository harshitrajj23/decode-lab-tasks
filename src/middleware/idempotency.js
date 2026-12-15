const crypto = require('node:crypto');
const { getDb } = require('../db/database');
const { ApiError } = require('./errorHandler');

const MAX_IDEMPOTENCY_KEY_LENGTH = 128;

function hashRequestBody(body) {
    const serialized = JSON.stringify(body === undefined ? null : body);
    return crypto.createHash('sha256').update(serialized).digest('hex');
}

/**
 * Supports optional Idempotency-Key header on POST requests to prevent duplicate side-effects.
 */
function idempotencyMiddleware(req, res, next) {
    if (req.method !== 'POST') {
        return next();
    }

    const rawKey = req.get('idempotency-key');
    if (rawKey === undefined) {
        return next();
    }

    const key = rawKey.trim();
    if (!key || key.length > MAX_IDEMPOTENCY_KEY_LENGTH) {
        return next(
            new ApiError(
                400,
                `Idempotency-Key header must be a non-empty string up to ${MAX_IDEMPOTENCY_KEY_LENGTH} characters`,
                {
                    code: 'INVALID_IDEMPOTENCY_KEY'
                }
            )
        );
    }

    const db = getDb();
    const scopePath = `${req.baseUrl}${req.path}`;
    const userId = req.auth ? req.auth.userId : 0;
    const requestHash = hashRequestBody(req.body);

    const existing = db
        .prepare(
            `SELECT request_hash, status_code, location, response_body
             FROM idempotency_keys
             WHERE idempotency_key = ? AND method = ? AND path = ? AND user_id = ?`
        )
        .get(key, req.method, scopePath, userId);

    if (existing) {
        if (existing.request_hash !== requestHash) {
            return next(
                new ApiError(
                    409,
                    'Idempotency-Key cannot be reused with a different request payload',
                    {
                        code: 'IDEMPOTENCY_KEY_REUSE_MISMATCH'
                    }
                )
            );
        }

        res.setHeader('Idempotent-Replayed', 'true');
        if (existing.location) {
            res.setHeader('Location', existing.location);
        }
        return res.status(existing.status_code).json(JSON.parse(existing.response_body));
    }

    const originalJson = res.json.bind(res);
    res.json = (payload) => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
            const location = res.getHeader('Location') ? String(res.getHeader('Location')) : null;
            db.prepare(
                `INSERT OR IGNORE INTO idempotency_keys
                 (idempotency_key, method, path, user_id, request_hash, status_code, location, response_body, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
            ).run(
                key,
                req.method,
                scopePath,
                userId,
                requestHash,
                res.statusCode,
                location,
                JSON.stringify(payload),
                new Date().toISOString()
            );
        }
        return originalJson(payload);
    };

    return next();
}

module.exports = {
    idempotencyMiddleware
};
