const express = require('express');
const { getDb, mapOrder } = require('../db/database');
const { ApiError } = require('../middleware/errorHandler');
const { isPrivilegedRole, requireAuth } = require('../middleware/auth');
const { idempotencyMiddleware } = require('../middleware/idempotency');
const { ORDER_STATUSES, orderWriteSchema } = require('../schemas/apiSchemas');
const { parsePositiveInt, parseOptionalStringQuery } = require('../utils/validation');
const { findRowByIdOrThrow } = require('../utils/resourceHelpers');

const router = express.Router();

router.use(requireAuth);

function ensureOrderAccess(req, ownerUserId) {
    if (!isPrivilegedRole(req.auth.role) && req.auth.userId !== ownerUserId) {
        throw new ApiError(403, 'Forbidden: you do not have access to this order', {
            code: 'FORBIDDEN'
        });
    }
}

function resolveOrderEntities(payload) {
    findRowByIdOrThrow('users', payload.userId, 'User', 'userId');
    const { row: product } = findRowByIdOrThrow('products', payload.productId, 'Product', 'productId');

    if (!product.in_stock && payload.status !== 'cancelled') {
        throw new ApiError(400, `Product '${product.name}' is currently out of stock`, {
            code: 'PRODUCT_OUT_OF_STOCK',
            details: [{ field: 'productId', message: 'selected product is out of stock' }]
        });
    }

    return {
        totalPrice: Number((product.price * payload.quantity).toFixed(2))
    };
}

// GET /orders - List orders (privileged see all, standard users see their own)
router.get('/', (req, res) => {
    const db = getDb();
    const clauses = [];
    const params = [];

    const requestedUserId =
        req.query.userId !== undefined ? parsePositiveInt(req.query.userId, 'userId') : undefined;

    if (!isPrivilegedRole(req.auth.role)) {
        if (requestedUserId !== undefined && requestedUserId !== req.auth.userId) {
            throw new ApiError(403, 'Forbidden: cannot query orders belonging to another user', {
                code: 'FORBIDDEN'
            });
        }
        clauses.push('user_id = ?');
        params.push(req.auth.userId);
    } else if (requestedUserId !== undefined) {
        clauses.push('user_id = ?');
        params.push(requestedUserId);
    }

    const status = parseOptionalStringQuery(req.query.status, 'status');
    if (status !== undefined) {
        if (!ORDER_STATUSES.includes(status)) {
            throw new ApiError(
                400,
                `Invalid query parameter status: must be one of ${ORDER_STATUSES.join(', ')}`,
                {
                    code: 'VALIDATION_ERROR',
                    details: [
                        {
                            field: 'status',
                            message: `status must be one of: ${ORDER_STATUSES.join(', ')}`
                        }
                    ]
                }
            );
        }
        clauses.push('status = ?');
        params.push(status);
    }

    const whereClause = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = db.prepare(`SELECT * FROM orders ${whereClause} ORDER BY id ASC`).all(...params);
    const orders = rows.map(mapOrder);

    res.status(200).json({
        status: 'ok',
        count: orders.length,
        orders
    });
});

// GET /orders/:id - Fetch an order (owner or privileged role)
router.get('/:id', (req, res) => {
    const { row } = findRowByIdOrThrow('orders', req.params.id, 'Order');
    ensureOrderAccess(req, row.user_id);

    res.status(200).json({
        status: 'ok',
        message: 'Order fetched successfully',
        order: mapOrder(row)
    });
});

// POST /orders - Create an order (supports optional Idempotency-Key header)
router.post('/', idempotencyMiddleware, (req, res) => {
    const payload = orderWriteSchema.parse(req.body, 'Order validation failed');
    ensureOrderAccess(req, payload.userId);

    const { totalPrice } = resolveOrderEntities(payload);
    const db = getDb();
    const createdAt = new Date().toISOString();

    const info = db
        .prepare(
            `INSERT INTO orders (user_id, product_id, quantity, total_price, status, created_at)
             VALUES (?, ?, ?, ?, ?, ?)`
        )
        .run(payload.userId, payload.productId, payload.quantity, totalPrice, payload.status, createdAt);

    const order = mapOrder(
        db.prepare('SELECT * FROM orders WHERE id = ?').get(Number(info.lastInsertRowid))
    );

    res.status(201)
        .location(`/orders/${order.id}`)
        .json({
            status: 'ok',
            message: 'Order created successfully',
            order
        });
});

// PUT /orders/:id - Replace an order (owner or privileged role)
router.put('/:id', (req, res) => {
    const { id, row: existing } = findRowByIdOrThrow('orders', req.params.id, 'Order');
    ensureOrderAccess(req, existing.user_id);

    const payload = orderWriteSchema.parse(req.body, 'Order validation failed');
    ensureOrderAccess(req, payload.userId);

    const { totalPrice } = resolveOrderEntities(payload);
    const db = getDb();
    const updatedAt = new Date().toISOString();

    db.prepare(
        `UPDATE orders
         SET user_id = ?, product_id = ?, quantity = ?, total_price = ?, status = ?, updated_at = ?
         WHERE id = ?`
    ).run(
        payload.userId,
        payload.productId,
        payload.quantity,
        totalPrice,
        payload.status,
        updatedAt,
        id
    );

    const order = mapOrder(db.prepare('SELECT * FROM orders WHERE id = ?').get(id));

    res.status(200).json({
        status: 'ok',
        message: 'Order updated successfully',
        order
    });
});

// DELETE /orders/:id - Remove an order (owner or privileged role)
router.delete('/:id', (req, res) => {
    const { id, row: existing } = findRowByIdOrThrow('orders', req.params.id, 'Order');
    ensureOrderAccess(req, existing.user_id);

    const db = getDb();
    db.prepare('DELETE FROM orders WHERE id = ?').run(id);

    res.status(204).send();
});

module.exports = router;
