const app = require('./app');
const { closeDatabase } = require('./db/database');

const PORT = Number(process.env.PORT) || 3000;

const server = app.listen(PORT, () => {
    console.log(`Server is running on http://localhost:${PORT}`);
    console.log(`Interactive API Docs: http://localhost:${PORT}/docs`);
});

function shutdown(signal) {
    console.log(`[Server] Received ${signal}, shutting down gracefully...`);
    server.close((err) => {
        closeDatabase();
        if (err) {
            console.error('[Server] Error during shutdown:', err);
            process.exit(1);
        }
        process.exit(0);
    });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

module.exports = server;
