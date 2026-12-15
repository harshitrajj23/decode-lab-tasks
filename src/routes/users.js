const crypto = require('node:crypto');
const express = require('express');
const { getDb, mapUser, rethrowConstraintError } = require('../db/database');
const { ApiError } = require('../middleware/errorHandler');
const {
    PRIVILEGED_ROLES,
    isPrivilegedRole,
    requireAuth,
    requireRole
} = require('../middleware/auth');
const { idempotencyMiddleware } = require('../middleware/idempotency');
const { userWriteSchema } = require('../schemas/apiSchemas');
const { hashPassword } = require('../utils/cryptoAuth');
const { parsePositiveInt, parseOptionalStringQuery } = require('../utils/validation');
const { findRowByIdOrThrow } = require('../utils/resourceHelpers');

const router = express.Router();

router.use(requireAuth);

function ensureSelfOrPrivileged(req, targetUserId) {
    if (!isPrivilegedRole(req.auth.role) && req.auth.userId !== targetUserId) {
        throw new ApiError(403, 'Forbidden: you can only access or modify your own user record', {
            code: 'FORBIDDEN'
        });
    }
}

// GET /users - List users (privileged roles only; optional ?role=...)
router.get('/', requireRole(...PRIVILEGED_ROLES), (req, res) => {
    const db = getDb();
    const role = parseOptionalStringQuery(req.query.role, 'role');

    const rows =
        role !== undefined
            ? db
                  .prepare('SELECT * FROM users WHERE LOWER(role) = LOWER(?) ORDER BY id ASC')
                  .all(role)
            : db.prepare('SELECT * FROM users ORDER BY id ASC').all();

    const users = rows.map(mapUser);
    res.status(200).json({
        status: 'ok',
        count: users.length,
        users
    });
});

// GET /users/:id - Fetch a single user (self or privileged role)
router.get('/:id', (req, res) => {
    const targetId = parsePositiveInt(req.params.id, 'id');
    ensureSelfOrPrivileged(req, targetId);

    const { row } = findRowByIdOrThrow('users', targetId, 'User');
    res.status(200).json({
        status: 'ok',
        message: 'User fetched successfully',
        user: mapUser(row)
    });
});

// POST /users - Create a user (privileged roles only, supports Idempotency-Key)
router.post('/', requireRole(...PRIVILEGED_ROLES), idempotencyMiddleware, (req, res) => {
    const payload = userWriteSchema.parse(req.body, 'User validation failed');
    const db = getDb();
    const rawPassword = payload.password || crypto.randomBytes(16).toString('hex');
    const passwordHash = hashPassword(rawPassword);
    const createdAt = new Date().toISOString();

    let newId;
    try {
        const info = db
            .prepare(
                `INSERT INTO users (name, email, password_hash, role, created_at)
                 VALUES (?, ?, ?, ?, ?)`
            )
            .run(payload.name, payload.email, passwordHash, payload.role, createdAt);
        newId = Number(info.lastInsertRowid);
    } catch (err) {
        rethrowConstraintError(err, {
            duplicateMessage: `A user with email '${payload.email}' already exists`
        });
    }

    const user = mapUser(db.prepare('SELECT * FROM users WHERE id = ?').get(newId));

    res.status(201)
        .location(`/users/${user.id}`)
        .json({
            status: 'ok',
            message: 'User created successfully',
            user
        });
});

// PUT /users/:id - Replace an existing user (self or privileged role)
router.put('/:id', (req, res) => {
    const targetId = parsePositiveInt(req.params.id, 'id');
    ensureSelfOrPrivileged(req, targetId);

    const { row: existing } = findRowByIdOrThrow('users', targetId, 'User');
    const payload = userWriteSchema.parse(req.body, 'User validation failed');

    if (!isPrivilegedRole(req.auth.role) && payload.role !== existing.role) {
        throw new ApiError(403, 'Forbidden: only privileged roles can change user roles', {
            code: 'FORBIDDEN'
        });
    }

    const db = getDb();
    const passwordHash = payload.password ? hashPassword(payload.password) : existing.password_hash;
    const updatedAt = new Date().toISOString();

    try {
        db.prepare(
            `UPDATE users
             SET name = ?, email = ?, password_hash = ?, role = ?, updated_at = ?
             WHERE id = ?`
        ).run(payload.name, payload.email, passwordHash, payload.role, updatedAt, targetId);
    } catch (err) {
        rethrowConstraintError(err, {
            duplicateMessage: `A user with email '${payload.email}' already exists`
        });
    }

    const user = mapUser(db.prepare('SELECT * FROM users WHERE id = ?').get(targetId));
    res.status(200).json({
        status: 'ok',
        message: 'User updated successfully',
        user
    });
});

// DELETE /users/:id - Delete a user (self or privileged role)
router.delete('/:id', (req, res) => {
    const targetId = parsePositiveInt(req.params.id, 'id');
    ensureSelfOrPrivileged(req, targetId);

    findRowByIdOrThrow('users', targetId, 'User');
    const db = getDb();

    try {
        db.prepare('DELETE FROM users WHERE id = ?').run(targetId);
    } catch (err) {
        rethrowConstraintError(err, {
            foreignKeyMessage: 'Cannot delete user because existing orders reference this user'
        });
    }

    res.status(204).send();
});

module.exports = router;
