/**
 * Stateless request logger middleware recording method, path, status, and latency.
 */
function requestLogger(req, res, next) {
    if (process.env.LOG_REQUESTS === 'false') {
        return next();
    }

    const startTime = process.hrtime.bigint();

    res.on('finish', () => {
        const durationMs = Number(process.hrtime.bigint() - startTime) / 1_000_000;
        const timestamp = new Date().toISOString();
        console.log(
            `[${timestamp}] ${req.method} ${req.originalUrl} -> ${res.statusCode} (${durationMs.toFixed(2)} ms)`
        );
    });

    next();
}

module.exports = {
    requestLogger
};
