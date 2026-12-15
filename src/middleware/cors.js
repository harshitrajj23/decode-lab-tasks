/**
 * Adds standard stateless CORS headers for browser clients and interactive API docs.
 */
function corsMiddleware(req, res, next) {
    res.setHeader('Access-Control-Allow-Origin', process.env.CORS_ORIGIN || '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, Idempotency-Key'
    );
    res.setHeader('Access-Control-Expose-Headers', 'Location, Idempotent-Replayed');

    if (req.method === 'OPTIONS') {
        return res.status(204).send();
    }

    return next();
}

module.exports = {
    corsMiddleware
};
