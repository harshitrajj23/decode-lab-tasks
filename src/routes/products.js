const express = require('express');
const { getDb, mapProduct, rethrowConstraintError } = require('../db/database');
const { PRIVILEGED_ROLES, requireAuth, requireRole } = require('../middleware/auth');
const { idempotencyMiddleware } = require('../middleware/idempotency');
const { productWriteSchema } = require('../schemas/apiSchemas');
const { parseOptionalStringQuery, parseOptionalBooleanQuery } = require('../utils/validation');
const { findRowByIdOrThrow } = require('../utils/resourceHelpers');

const router = express.Router();

// GET /products - Public catalog with optional ?category=...&inStock=true|false
router.get('/', (req, res) => {
    const db = getDb();
    const category = parseOptionalStringQuery(req.query.category, 'category');
    const inStock = parseOptionalBooleanQuery(req.query.inStock, 'inStock');

    const clauses = [];
    const params = [];

    if (category !== undefined) {
        clauses.push('LOWER(category) = LOWER(?)');
        params.push(category);
    }

    if (inStock !== undefined) {
        clauses.push('in_stock = ?');
        params.push(inStock ? 1 : 0);
    }

    const whereClause = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = db.prepare(`SELECT * FROM products ${whereClause} ORDER BY id ASC`).all(...params);
    const products = rows.map(mapProduct);

    res.status(200).json({
        status: 'ok',
        count: products.length,
        products
    });
});

// GET /products/:id - Public single product lookup
router.get('/:id', (req, res) => {
    const { row } = findRowByIdOrThrow('products', req.params.id, 'Product');

    res.status(200).json({
        status: 'ok',
        message: 'Product fetched successfully',
        product: mapProduct(row)
    });
});

// POST /products - Create a product (privileged roles only, supports Idempotency-Key)
router.post(
    '/',
    requireAuth,
    requireRole(...PRIVILEGED_ROLES),
    idempotencyMiddleware,
    (req, res) => {
        const payload = productWriteSchema.parse(req.body, 'Product validation failed');
        const db = getDb();
        const createdAt = new Date().toISOString();

        const info = db
            .prepare(
                `INSERT INTO products (name, category, price, in_stock, created_at)
                 VALUES (?, ?, ?, ?, ?)`
            )
            .run(payload.name, payload.category, payload.price, payload.inStock ? 1 : 0, createdAt);

        const product = mapProduct(
            db.prepare('SELECT * FROM products WHERE id = ?').get(Number(info.lastInsertRowid))
        );

        res.status(201)
            .location(`/products/${product.id}`)
            .json({
                status: 'ok',
                message: 'Product created successfully',
                product
            });
    }
);

// PUT /products/:id - Replace a product (privileged roles only)
router.put('/:id', requireAuth, requireRole(...PRIVILEGED_ROLES), (req, res) => {
    const { id } = findRowByIdOrThrow('products', req.params.id, 'Product');
    const payload = productWriteSchema.parse(req.body, 'Product validation failed');
    const db = getDb();
    const updatedAt = new Date().toISOString();

    db.prepare(
        `UPDATE products
         SET name = ?, category = ?, price = ?, in_stock = ?, updated_at = ?
         WHERE id = ?`
    ).run(payload.name, payload.category, payload.price, payload.inStock ? 1 : 0, updatedAt, id);

    const product = mapProduct(db.prepare('SELECT * FROM products WHERE id = ?').get(id));

    res.status(200).json({
        status: 'ok',
        message: 'Product updated successfully',
        product
    });
});

// DELETE /products/:id - Delete a product (privileged roles only)
router.delete('/:id', requireAuth, requireRole(...PRIVILEGED_ROLES), (req, res) => {
    const { id } = findRowByIdOrThrow('products', req.params.id, 'Product');
    const db = getDb();

    try {
        db.prepare('DELETE FROM products WHERE id = ?').run(id);
    } catch (err) {
        rethrowConstraintError(err, {
            foreignKeyMessage: 'Cannot delete product because existing orders reference it'
        });
    }

    res.status(204).send();
});

module.exports = router;
