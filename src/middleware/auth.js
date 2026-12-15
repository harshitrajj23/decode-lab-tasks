const { getDb } = require('../db/database');
const { verifyJwt } = require('../utils/cryptoAuth');
const { ApiError } = require('./errorHandler');

const PRIVILEGED_ROLES = ['admin', 'backend_engineer'];

function isPrivilegedRole(role) {
    return PRIVILEGED_ROLES.includes(role);
}

/**
 * Extracts and verifies a stateless Bearer JWT token on every protected request.
 */
function requireAuth(req, res, next) {
    const authHeader = req.get('authorization');
    if (!authHeader) {
        return next(
            new ApiError(401, 'Authentication required: missing Authorization header', {
                code: 'UNAUTHORIZED'
            })
        );
    }

    const match = authHeader.match(/^Bearer\s+(\S+)$/i);
    if (!match) {
        return next(
            new ApiError(401, 'Authentication required: expected Bearer <token>', {
                code: 'UNAUTHORIZED'
            })
        );
    }

    let claims;
    try {
        claims = verifyJwt(match[1]);
    } catch (err) {
        return next(
            new ApiError(401, err.message || 'Invalid authentication token', {
                code: err.code || 'TOKEN_INVALID'
            })
        );
    }

    const db = getDb();
    const userRow = db
        .prepare('SELECT id, name, email, role FROM users WHERE id = ?')
        .get(claims.userId);

    if (!userRow) {
        return next(
            new ApiError(401, 'Authenticated user account no longer exists', {
                code: 'UNAUTHORIZED'
            })
        );
    }

    req.auth = {
        userId: userRow.id,
        name: userRow.name,
        email: userRow.email,
        role: userRow.role
    };

    return next();
}

/**
 * Enforces role-based authorization after requireAuth.
 * @param  {...string} allowedRoles
 */
function requireRole(...allowedRoles) {
    return (req, res, next) => {
        if (!req.auth) {
            return next(
                new ApiError(401, 'Authentication required', {
                    code: 'UNAUTHORIZED'
                })
            );
        }

        if (!allowedRoles.includes(req.auth.role)) {
            return next(
                new ApiError(
                    403,
                    `Forbidden: requires one of roles [${allowedRoles.join(', ')}]`,
                    {
                        code: 'FORBIDDEN'
                    }
                )
            );
        }

        return next();
    };
}

module.exports = {
    PRIVILEGED_ROLES,
    isPrivilegedRole,
    requireAuth,
    requireRole
};
