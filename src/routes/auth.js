const express = require('express');
const { getDb, mapUser, rethrowConstraintError } = require('../db/database');
const { ApiError } = require('../middleware/errorHandler');
const { requireAuth } = require('../middleware/auth');
const { registerSchema, loginSchema } = require('../schemas/apiSchemas');
const {
    DEFAULT_EXPIRES_IN_SECONDS,
    hashPassword,
    verifyPassword,
    signJwt
} = require('../utils/cryptoAuth');

const router = express.Router();

// POST /auth/register - Create a member account and issue a Bearer JWT
router.post('/register', (req, res) => {
    const payload = registerSchema.parse(req.body, 'Registration validation failed');
    const db = getDb();
    const passwordHash = hashPassword(payload.password);
    const createdAt = new Date().toISOString();

    let userId;
    try {
        const result = db
            .prepare(
                `INSERT INTO users (name, email, password_hash, role, created_at)
                 VALUES (?, ?, ?, 'member', ?)`
            )
            .run(payload.name, payload.email, passwordHash, createdAt);
        userId = Number(result.lastInsertRowid);
    } catch (err) {
        rethrowConstraintError(err, {
            duplicateMessage: `A user with email '${payload.email}' already exists`
        });
    }

    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    const user = mapUser(userRow);
    const { token, expiresIn } = signJwt(
        { userId: user.id, email: user.email, role: user.role },
        DEFAULT_EXPIRES_IN_SECONDS
    );

    res.status(201)
        .location(`/users/${user.id}`)
        .json({
            status: 'ok',
            message: 'User registered successfully',
            token,
            expiresIn,
            user
        });
});

// POST /auth/login - Verify credentials and issue a stateless Bearer JWT
router.post('/login', (req, res) => {
    const payload = loginSchema.parse(req.body, 'Login validation failed');
    const db = getDb();

    const userRow = db.prepare('SELECT * FROM users WHERE email = ?').get(payload.email);
    if (!userRow || !verifyPassword(payload.password, userRow.password_hash)) {
        throw new ApiError(401, 'Invalid email or password', {
            code: 'INVALID_CREDENTIALS'
        });
    }

    const user = mapUser(userRow);
    const { token, expiresIn } = signJwt(
        { userId: user.id, email: user.email, role: user.role },
        DEFAULT_EXPIRES_IN_SECONDS
    );

    res.status(200).json({
        status: 'ok',
        message: 'Login successful',
        token,
        expiresIn,
        user
    });
});

// GET /auth/me - Return the authenticated user's profile
router.get('/me', requireAuth, (req, res) => {
    const db = getDb();
    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(req.auth.userId);
    res.status(200).json({
        status: 'ok',
        user: mapUser(userRow)
    });
});

module.exports = router;
