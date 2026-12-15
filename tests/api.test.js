process.env.NODE_ENV = 'test';
process.env.LOG_REQUESTS = 'false';
process.env.DB_PATH = ':memory:';
process.env.JWT_SECRET = 'test-jwt-secret-key-for-automated-suite';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const app = require('../src/app');
const {
    DEFAULT_SEED_PASSWORD,
    getDb,
    resetDatabase,
    closeDatabase
} = require('../src/db/database');
const { signJwt } = require('../src/utils/cryptoAuth');
const { errorHandler } = require('../src/middleware/errorHandler');

let server;
let baseUrl;

async function request(reqPath, { method = 'GET', body, token, headers = {} } = {}) {
    const reqHeaders = { ...headers };
    if (token) {
        reqHeaders.Authorization = `Bearer ${token}`;
    }

    const options = {
        method,
        headers: reqHeaders
    };

    if (body !== undefined) {
        if (typeof body === 'string') {
            options.body = body;
        } else {
            options.body = JSON.stringify(body);
            reqHeaders['Content-Type'] = reqHeaders['Content-Type'] || 'application/json';
        }
    }

    const res = await fetch(`${baseUrl}${reqPath}`, options);
    const text = await res.text();
    const contentType = res.headers.get('content-type') || '';
    const parsedBody =
        text && contentType.includes('application/json') ? JSON.parse(text) : text || null;

    return { status: res.status, headers: res.headers, body: parsedBody };
}

async function loginAs(email, password = DEFAULT_SEED_PASSWORD) {
    const res = await request('/auth/login', {
        method: 'POST',
        body: { email, password }
    });
    assert.equal(res.status, 200);
    return res.body.token;
}

before(async () => {
    await new Promise((resolve) => {
        server = app.listen(0, '127.0.0.1', () => {
            const { port } = server.address();
            baseUrl = `http://127.0.0.1:${port}`;
            resolve();
        });
    });
});

after(async () => {
    await new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
    });
    closeDatabase();
});

beforeEach(() => {
    resetDatabase();
});

describe('System, Health & OpenAPI Docs', () => {
    it('GET / and GET /health report ok status and live SQLite connection', async () => {
        const root = await request('/');
        assert.equal(root.status, 200);
        assert.equal(root.body.status, 'ok');
        assert.equal(root.body.endpoints.docs, '/docs');
        assert.equal(root.body.endpoints.openapi, '/openapi.json');

        const health = await request('/health');
        assert.equal(health.status, 200);
        assert.equal(health.body.status, 'ok');
        assert.equal(health.body.database, 'connected');
        assert.equal(typeof health.body.instanceId, 'string');
    });

    it('GET /openapi.json returns OpenAPI 3.0.3 spec and GET /docs serves interactive HTML', async () => {
        const spec = await request('/openapi.json');
        assert.equal(spec.status, 200);
        assert.equal(spec.body.openapi, '3.0.3');
        assert.ok(spec.body.paths['/auth/login']);
        assert.ok(spec.body.paths['/orders']);
        assert.ok(spec.body.components.securitySchemes.bearerAuth);

        const docs = await request('/docs');
        assert.equal(docs.status, 200);
        assert.ok((docs.headers.get('content-type') || '').includes('text/html'));
        assert.ok(docs.body.includes('API Explorer'));
    });
});

describe('Stateless JWT Authentication (/auth)', () => {
    it('registers a new member, prevents duplicate registration, and validates login', async () => {
        const reg = await request('/auth/register', {
            method: 'POST',
            body: {
                name: 'Alice',
                email: 'ALICE@DecodeLabs.tech',
                password: 'StrongPassword123'
            }
        });
        assert.equal(reg.status, 201);
        assert.equal(reg.body.user.email, 'alice@decodelabs.tech');
        assert.equal(reg.body.user.role, 'member');
        assert.equal(reg.body.user.passwordHash, undefined);
        assert.ok(reg.body.token);

        const dup = await request('/auth/register', {
            method: 'POST',
            body: {
                name: 'Alice Duplicate',
                email: 'alice@decodelabs.tech',
                password: 'StrongPassword123'
            }
        });
        assert.equal(dup.status, 409);

        const badLogin = await request('/auth/login', {
            method: 'POST',
            body: { email: 'alice@decodelabs.tech', password: 'WrongPassword' }
        });
        assert.equal(badLogin.status, 401);
        assert.equal(badLogin.body.error.code, 'INVALID_CREDENTIALS');

        const me = await request('/auth/me', { token: reg.body.token });
        assert.equal(me.status, 200);
        assert.equal(me.body.user.email, 'alice@decodelabs.tech');
    });

    it('rejects missing, tampered, and expired JWT tokens with 401', async () => {
        const missing = await request('/auth/me');
        assert.equal(missing.status, 401);

        const tampered = await request('/auth/me', { token: 'invalid.jwt.token' });
        assert.equal(tampered.status, 401);

        const { token: expired } = signJwt(
            { userId: 1, email: 'harshit@decodelabs.tech', role: 'backend_engineer' },
            -10
        );
        const expiredRes = await request('/auth/me', { token: expired });
        assert.equal(expiredRes.status, 401);
        assert.equal(expiredRes.body.error.code, 'TOKEN_EXPIRED');
    });
});

describe('Users API & Role/Ownership Authorization (/users)', () => {
    it('allows privileged users to list/create/update users and protects referenced users on delete', async () => {
        const adminToken = await loginAs('harshit@decodelabs.tech');

        const list = await request('/users?role=developer', { token: adminToken });
        assert.equal(list.status, 200);
        assert.equal(list.body.count, 1);
        assert.equal(list.body.users[0].name, 'Rahul');

        const created = await request('/users', {
            method: 'POST',
            token: adminToken,
            body: { name: 'Charlie', email: 'charlie@decodelabs.tech', role: 'developer' }
        });
        assert.equal(created.status, 201);
        assert.equal(created.headers.get('location'), '/users/3');

        // User 1 is referenced by seeded order 1 -> 409 Conflict on delete
        const fkBlocked = await request('/users/1', { method: 'DELETE', token: adminToken });
        assert.equal(fkBlocked.status, 409);
        assert.equal(fkBlocked.body.error.code, 'RESOURCE_IN_USE');

        // Unreferenced user 3 deletes cleanly with 204
        const deleted = await request('/users/3', { method: 'DELETE', token: adminToken });
        assert.equal(deleted.status, 204);
    });

    it('enforces 401 without token and 403 when non-privileged user accesses restricted routes', async () => {
        const unauth = await request('/users');
        assert.equal(unauth.status, 401);

        const devToken = await loginAs('rahul@decodelabs.tech');

        const listForbidden = await request('/users', { token: devToken });
        assert.equal(listForbidden.status, 403);

        const otherUserForbidden = await request('/users/1', { token: devToken });
        assert.equal(otherUserForbidden.status, 403);

        const selfGet = await request('/users/2', { token: devToken });
        assert.equal(selfGet.status, 200);
        assert.equal(selfGet.body.user.name, 'Rahul');

        const selfRoleEscalation = await request('/users/2', {
            method: 'PUT',
            token: devToken,
            body: { name: 'Rahul', email: 'rahul@decodelabs.tech', role: 'admin' }
        });
        assert.equal(selfRoleEscalation.status, 403);
    });
});

describe('Products API (/products)', () => {
    it('supports public GET catalog with filters and restricts mutations to privileged roles', async () => {
        const publicList = await request('/products?category=Hardware&inStock=true');
        assert.equal(publicList.status, 200);
        assert.equal(publicList.body.count, 1);

        const devToken = await loginAs('rahul@decodelabs.tech');
        const forbiddenCreate = await request('/products', {
            method: 'POST',
            token: devToken,
            body: { name: 'Mouse', category: 'Hardware', price: 29.99 }
        });
        assert.equal(forbiddenCreate.status, 403);

        const adminToken = await loginAs('harshit@decodelabs.tech');
        const created = await request('/products', {
            method: 'POST',
            token: adminToken,
            body: { name: 'Laptop Stand', category: 'Accessories', price: 39.996, inStock: true }
        });
        assert.equal(created.status, 201);
        assert.equal(created.body.product.price, 40);

        const updated = await request('/products/3', {
            method: 'PUT',
            token: adminToken,
            body: { name: 'Laptop Stand Pro', category: 'Accessories', price: 45, inStock: true }
        });
        assert.equal(updated.status, 200);
        assert.equal(updated.body.product.name, 'Laptop Stand Pro');

        const deleted = await request('/products/3', { method: 'DELETE', token: adminToken });
        assert.equal(deleted.status, 204);
    });
});

describe('Orders API & Idempotency-Key (/orders)', () => {
    it('enforces order ownership, stock checks, and totalPrice computation', async () => {
        const devToken = await loginAs('rahul@decodelabs.tech');
        const adminToken = await loginAs('harshit@decodelabs.tech');

        // Rahul (id=2) cannot create an order for Harshit (id=1)
        const crossUserOrder = await request('/orders', {
            method: 'POST',
            token: devToken,
            body: { userId: 1, productId: 2, quantity: 1 }
        });
        assert.equal(crossUserOrder.status, 403);

        // Rahul creates his own order
        const ownOrder = await request('/orders', {
            method: 'POST',
            token: devToken,
            body: { userId: 2, productId: 2, quantity: 2, status: 'confirmed' }
        });
        assert.equal(ownOrder.status, 201);
        assert.equal(ownOrder.body.order.totalPrice, 99);

        // Rahul sees only his order; cannot inspect Harshit's order (id=1)
        const devOrders = await request('/orders', { token: devToken });
        assert.equal(devOrders.status, 200);
        assert.equal(devOrders.body.count, 1);
        assert.equal(devOrders.body.orders[0].userId, 2);

        const forbiddenOrder = await request('/orders/1', { token: devToken });
        assert.equal(forbiddenOrder.status, 403);

        // Out-of-stock check
        await request('/products/2', {
            method: 'PUT',
            token: adminToken,
            body: { name: 'USB-C Hub', category: 'Accessories', price: 49.5, inStock: false }
        });
        const outOfStock = await request('/orders', {
            method: 'POST',
            token: devToken,
            body: { userId: 2, productId: 2, quantity: 1 }
        });
        assert.equal(outOfStock.status, 400);
        assert.equal(outOfStock.body.error.code, 'PRODUCT_OUT_OF_STOCK');
    });

    it('deduplicates retries with Idempotency-Key and rejects mismatched payload reuse', async () => {
        const devToken = await loginAs('rahul@decodelabs.tech');
        const orderPayload = { userId: 2, productId: 2, quantity: 2, status: 'confirmed' };

        // First failed attempt (invalid quantity) is NOT cached
        const badAttempt = await request('/orders', {
            method: 'POST',
            token: devToken,
            headers: { 'Idempotency-Key': 'retry-key-1' },
            body: { userId: 2, productId: 2, quantity: 0 }
        });
        assert.equal(badAttempt.status, 400);

        // First valid attempt succeeds and caches response
        const first = await request('/orders', {
            method: 'POST',
            token: devToken,
            headers: { 'Idempotency-Key': 'retry-key-1' },
            body: orderPayload
        });
        assert.equal(first.status, 201);
        assert.equal(first.headers.get('idempotent-replayed'), null);

        // Exact retry replays cached 201 without creating a duplicate order
        const replay = await request('/orders', {
            method: 'POST',
            token: devToken,
            headers: { 'Idempotency-Key': 'retry-key-1' },
            body: orderPayload
        });
        assert.equal(replay.status, 201);
        assert.equal(replay.headers.get('idempotent-replayed'), 'true');
        assert.equal(replay.headers.get('location'), first.headers.get('location'));
        assert.deepEqual(replay.body, first.body);

        const ordersList = await request('/orders', { token: devToken });
        assert.equal(ordersList.body.count, 1);

        // Reusing same key with different payload returns 409 Conflict
        const mismatch = await request('/orders', {
            method: 'POST',
            token: devToken,
            headers: { 'Idempotency-Key': 'retry-key-1' },
            body: { userId: 2, productId: 2, quantity: 5, status: 'confirmed' }
        });
        assert.equal(mismatch.status, 409);
        assert.equal(mismatch.body.error.code, 'IDEMPOTENCY_KEY_REUSE_MISMATCH');

        // Blank Idempotency-Key returns 400
        const blankKey = await request('/orders', {
            method: 'POST',
            token: devToken,
            headers: { 'Idempotency-Key': '   ' },
            body: orderPayload
        });
        assert.equal(blankKey.status, 400);
        assert.equal(blankKey.body.error.code, 'INVALID_IDEMPOTENCY_KEY');
    });
});

describe('SQLite Disk Persistence Across Restarts', () => {
    it('persists created records after closing and reopening the database file', () => {
        const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'backend-p1-db-'));
        const tempDbPath = path.join(tempDir, 'persist.db');
        const prevDbPath = process.env.DB_PATH;

        try {
            closeDatabase();
            process.env.DB_PATH = tempDbPath;

            const db1 = getDb();
            db1.prepare(
                `INSERT INTO products (name, category, price, in_stock, created_at)
                 VALUES (?, ?, ?, ?, ?)`
            ).run('Persistent Monitor', 'Hardware', 299.99, 1, new Date().toISOString());

            closeDatabase();

            const db2 = getDb();
            const found = db2
                .prepare('SELECT name, price FROM products WHERE name = ?')
                .get('Persistent Monitor');
            assert.ok(found);
            assert.equal(found.price, 299.99);
        } finally {
            closeDatabase();
            process.env.DB_PATH = prevDbPath;
            getDb();
            fs.rmSync(tempDir, { recursive: true, force: true });
        }
    });
});

describe('HTTP Contract & Global Error Handling', () => {
    it('returns 400 on malformed JSON and missing body, and 404 on unknown routes', async () => {
        const malformed = await request('/auth/login', {
            method: 'POST',
            body: '{"email": "broken"',
            headers: { 'Content-Type': 'application/json' }
        });
        assert.equal(malformed.status, 400);
        assert.equal(malformed.body.error.code, 'INVALID_JSON');

        const missingBody = await request('/auth/login', { method: 'POST' });
        assert.equal(missingBody.status, 400);
        assert.equal(missingBody.body.error.code, 'INVALID_BODY');

        const notFound = await request('/nonexistent-endpoint');
        assert.equal(notFound.status, 404);
        assert.equal(notFound.body.error.code, 'ROUTE_NOT_FOUND');
    });

    it('returns structured 500 JSON without leaking internal error details', async () => {
        const testApp = express();
        testApp.get('/boom', () => {
            throw new Error('Sensitive internal failure');
        });
        testApp.use(errorHandler);

        const tempServer = await new Promise((resolve) => {
            const s = testApp.listen(0, '127.0.0.1', () => resolve(s));
        });

        try {
            const { port } = tempServer.address();
            const res = await fetch(`http://127.0.0.1:${port}/boom`);
            const json = await res.json();
            assert.equal(res.status, 500);
            assert.equal(json.error.code, 'INTERNAL_SERVER_ERROR');
            assert.ok(!JSON.stringify(json).includes('Sensitive internal failure'));
        } finally {
            await new Promise((resolve, reject) => {
                tempServer.close((err) => (err ? reject(err) : resolve()));
            });
        }
    });
});
