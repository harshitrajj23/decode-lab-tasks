const os = require('node:os');
const express = require('express');
const { getDb, checkDatabaseHealth } = require('./db/database');
const { corsMiddleware } = require('./middleware/cors');
const { requestLogger } = require('./middleware/logger');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');
const docsRouter = require('./routes/docs');
const authRouter = require('./routes/auth');
const usersRouter = require('./routes/users');
const productsRouter = require('./routes/products');
const ordersRouter = require('./routes/orders');

const app = express();
const INSTANCE_ID = process.env.INSTANCE_ID || `${os.hostname()}:${process.pid}`;

// Ensure database schema & seed data are initialized on startup
getDb();

// Security, CORS, JSON parsing, and stateless telemetry middleware
app.disable('x-powered-by');
app.use(corsMiddleware);
app.use(express.json({ limit: '100kb' }));
app.use(requestLogger);

// Root & health endpoints
app.get('/', (req, res) => {
    res.status(200).json({
        status: 'ok',
        message: 'Backend server is running',
        service: 'DecodeLabs Backend Project 1 - Production REST API',
        endpoints: {
            health: '/health',
            docs: '/docs',
            openapi: '/openapi.json',
            auth: '/auth',
            users: '/users',
            products: '/products',
            orders: '/orders'
        }
    });
});

app.get('/health', (req, res) => {
    let dbOk = false;
    try {
        dbOk = checkDatabaseHealth();
    } catch {
        dbOk = false;
    }

    if (!dbOk) {
        return res.status(503).json({
            status: 'error',
            database: 'disconnected',
            instanceId: INSTANCE_ID,
            timestamp: new Date().toISOString()
        });
    }

    return res.status(200).json({
        status: 'ok',
        database: 'connected',
        instanceId: INSTANCE_ID,
        pid: process.pid,
        uptimeSeconds: Number(process.uptime().toFixed(2)),
        timestamp: new Date().toISOString()
    });
});

// Documentation, Auth, and Resource Routers
app.use(docsRouter);
app.use('/auth', authRouter);
app.use('/users', usersRouter);
app.use('/products', productsRouter);
app.use('/orders', ordersRouter);

// Unmatched route & centralized error handling
app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
