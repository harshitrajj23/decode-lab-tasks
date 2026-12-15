const crypto = require('node:crypto');

const JWT_ALGORITHM = 'HS256';
const DEFAULT_EXPIRES_IN_SECONDS = Number(process.env.JWT_EXPIRES_IN_SECONDS) || 3600;
const DEV_FALLBACK_SECRET = 'dev-only-decodelabs-jwt-secret-change-in-prod';

let warnedDefaultSecret = false;

function getJwtSecret() {
    if (process.env.JWT_SECRET && process.env.JWT_SECRET.trim()) {
        return process.env.JWT_SECRET;
    }

    if (process.env.NODE_ENV !== 'test' && !warnedDefaultSecret) {
        warnedDefaultSecret = true;
        console.warn('[Auth] JWT_SECRET not set; using development fallback secret.');
    }

    return DEV_FALLBACK_SECRET;
}

function base64UrlEncode(input) {
    const buffer = Buffer.isBuffer(input) ? input : Buffer.from(input, 'utf8');
    return buffer.toString('base64url');
}

function base64UrlDecodeJson(segment) {
    const raw = Buffer.from(segment, 'base64url').toString('utf8');
    return JSON.parse(raw);
}

/**
 * Hashes a plaintext password with a random salt using scrypt.
 * @param {string} password
 * @returns {string}
 */
function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(password, salt, 64).toString('hex');
    return `${salt}:${derived}`;
}

/**
 * Verifies a plaintext password against a stored scrypt hash in constant time.
 * @param {string} password
 * @param {string} storedHash
 * @returns {boolean}
 */
function verifyPassword(password, storedHash) {
    if (typeof storedHash !== 'string' || !storedHash.includes(':')) {
        return false;
    }
    const [salt, keyHex] = storedHash.split(':');
    if (!salt || !keyHex) {
        return false;
    }

    const expected = Buffer.from(keyHex, 'hex');
    const actual = crypto.scryptSync(password, salt, 64);
    if (expected.length !== actual.length) {
        return false;
    }
    return crypto.timingSafeEqual(expected, actual);
}

/**
 * Signs an RFC 7519 HS256 JWT token for stateless authentication.
 * @param {{ userId: number, email: string, role: string }} claims
 * @param {number} [expiresInSeconds]
 * @returns {{ token: string, expiresIn: number }}
 */
function signJwt({ userId, email, role }, expiresInSeconds = DEFAULT_EXPIRES_IN_SECONDS) {
    const nowSec = Math.floor(Date.now() / 1000);
    const header = { alg: JWT_ALGORITHM, typ: 'JWT' };
    const payload = {
        sub: String(userId),
        email,
        role,
        iat: nowSec,
        exp: nowSec + expiresInSeconds
    };

    const encodedHeader = base64UrlEncode(JSON.stringify(header));
    const encodedPayload = base64UrlEncode(JSON.stringify(payload));
    const signingInput = `${encodedHeader}.${encodedPayload}`;

    const signature = crypto
        .createHmac('sha256', getJwtSecret())
        .update(signingInput)
        .digest('base64url');

    return {
        token: `${signingInput}.${signature}`,
        expiresIn: expiresInSeconds
    };
}

/**
 * Verifies an HS256 JWT token and returns its decoded claims, or throws an AuthError.
 * @param {string} token
 * @returns {{ userId: number, email: string, role: string, iat: number, exp: number }}
 */
function verifyJwt(token) {
    if (typeof token !== 'string') {
        const err = new Error('Malformed token');
        err.code = 'TOKEN_INVALID';
        throw err;
    }

    const parts = token.split('.');
    if (parts.length !== 3) {
        const err = new Error('Malformed token');
        err.code = 'TOKEN_INVALID';
        throw err;
    }

    const [encodedHeader, encodedPayload, encodedSignature] = parts;
    let header;
    let payload;
    try {
        header = base64UrlDecodeJson(encodedHeader);
        payload = base64UrlDecodeJson(encodedPayload);
    } catch {
        const err = new Error('Invalid token encoding');
        err.code = 'TOKEN_INVALID';
        throw err;
    }

    if (!header || header.alg !== JWT_ALGORITHM || header.typ !== 'JWT') {
        const err = new Error('Unsupported token algorithm');
        err.code = 'TOKEN_INVALID';
        throw err;
    }

    const signingInput = `${encodedHeader}.${encodedPayload}`;
    const expectedSig = crypto
        .createHmac('sha256', getJwtSecret())
        .update(signingInput)
        .digest();

    const actualSig = Buffer.from(encodedSignature, 'base64url');
    if (expectedSig.length !== actualSig.length || !crypto.timingSafeEqual(expectedSig, actualSig)) {
        const err = new Error('Invalid token signature');
        err.code = 'TOKEN_INVALID';
        throw err;
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
        const err = new Error('Token has expired');
        err.code = 'TOKEN_EXPIRED';
        throw err;
    }

    const userId = Number(payload.sub);
    if (!Number.isSafeInteger(userId) || userId <= 0) {
        const err = new Error('Invalid token subject');
        err.code = 'TOKEN_INVALID';
        throw err;
    }

    return {
        userId,
        email: payload.email,
        role: payload.role,
        iat: payload.iat,
        exp: payload.exp
    };
}

module.exports = {
    DEFAULT_EXPIRES_IN_SECONDS,
    hashPassword,
    verifyPassword,
    signJwt,
    verifyJwt
};
