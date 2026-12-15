const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { ApiError } = require('../middleware/errorHandler');
const { hashPassword } = require('../utils/cryptoAuth');

const DEFAULT_DB_PATH = path.join(__dirname, '../../data/app.db');
const DEFAULT_SEED_PASSWORD = process.env.SEED_USER_PASSWORD || 'DecodeLabs@2026';

let dbInstance = null;
let cachedSeedHash = null;

function getSeedPasswordHash() {
    if (!cachedSeedHash) {
        cachedSeedHash = hashPassword(DEFAULT_SEED_PASSWORD);
    }
    return cachedSeedHash;
}

function getDbPath() {
    return process.env.DB_PATH || DEFAULT_DB_PATH;
}

function createSchema(db) {
    db.exec(`
        PRAGMA foreign_keys = ON;
        PRAGMA busy_timeout = 5000;

        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            email TEXT NOT NULL UNIQUE,
            password_hash TEXT NOT NULL,
            role TEXT NOT NULL DEFAULT 'member',
            created_at TEXT NOT NULL,
            updated_at TEXT
        );

        CREATE TABLE IF NOT EXISTS products (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            category TEXT NOT NULL,
            price REAL NOT NULL CHECK(price > 0),
            in_stock INTEGER NOT NULL DEFAULT 1 CHECK(in_stock IN (0, 1)),
            created_at TEXT NOT NULL,
            updated_at TEXT
        );

        CREATE TABLE IF NOT EXISTS orders (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
            product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
            quantity INTEGER NOT NULL CHECK(quantity > 0),
            total_price REAL NOT NULL CHECK(total_price > 0),
            status TEXT NOT NULL DEFAULT 'pending',
            created_at TEXT NOT NULL,
            updated_at TEXT
        );

        CREATE TABLE IF NOT EXISTS idempotency_keys (
            idempotency_key TEXT NOT NULL,
            method TEXT NOT NULL,
            path TEXT NOT NULL,
            user_id INTEGER NOT NULL DEFAULT 0,
            request_hash TEXT NOT NULL,
            status_code INTEGER NOT NULL,
            location TEXT,
            response_body TEXT NOT NULL,
            created_at TEXT NOT NULL,
            PRIMARY KEY (idempotency_key, method, path, user_id)
        );
    `);
}

function seedDatabase(db) {
    const userCount = db.prepare('SELECT COUNT(*) AS count FROM users').get().count;
    if (userCount > 0) {
        return;
    }

    const passwordHash = getSeedPasswordHash();

    const insertUser = db.prepare(`
        INSERT INTO users (name, email, password_hash, role, created_at)
        VALUES (?, ?, ?, ?, ?)
    `);
    insertUser.run(
        'Harshit',
        'harshit@decodelabs.tech',
        passwordHash,
        'backend_engineer',
        '2026-12-01T09:00:00.000Z'
    );
    insertUser.run(
        'Rahul',
        'rahul@decodelabs.tech',
        passwordHash,
        'developer',
        '2026-12-01T09:05:00.000Z'
    );

    const productCount = db.prepare('SELECT COUNT(*) AS count FROM products').get().count;
    if (productCount === 0) {
        const insertProduct = db.prepare(`
            INSERT INTO products (name, category, price, in_stock, created_at)
            VALUES (?, ?, ?, ?, ?)
        `);
        insertProduct.run(
            'Mechanical Keyboard',
            'Hardware',
            129.99,
            1,
            '2026-12-01T09:10:00.000Z'
        );
        insertProduct.run(
            'USB-C Hub',
            'Accessories',
            49.5,
            1,
            '2026-12-01T09:15:00.000Z'
        );
    }

    const orderCount = db.prepare('SELECT COUNT(*) AS count FROM orders').get().count;
    if (orderCount === 0) {
        db.prepare(`
            INSERT INTO orders (user_id, product_id, quantity, total_price, status, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
        `).run(1, 1, 1, 129.99, 'confirmed', '2026-12-01T09:20:00.000Z');
    }
}

/**
 * Opens (if needed), configures, and returns the SQLite DatabaseSync connection.
 * @returns {DatabaseSync}
 */
function getDb() {
    if (dbInstance) {
        return dbInstance;
    }

    const dbPath = getDbPath();
    if (dbPath !== ':memory:') {
        fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }

    dbInstance = new DatabaseSync(dbPath);
    if (dbPath !== ':memory:') {
        dbInstance.exec('PRAGMA journal_mode = WAL;');
    }
    createSchema(dbInstance);
    seedDatabase(dbInstance);
    return dbInstance;
}

/**
 * Resets all tables and auto-increment sequences back to seed state (primarily for tests).
 */
function resetDatabase() {
    const db = getDb();
    db.exec(`
        PRAGMA foreign_keys = OFF;
        DELETE FROM idempotency_keys;
        DELETE FROM orders;
        DELETE FROM products;
        DELETE FROM users;
        DELETE FROM sqlite_sequence WHERE name IN ('users', 'products', 'orders');
        PRAGMA foreign_keys = ON;
    `);
    seedDatabase(db);
}

/**
 * Closes the active SQLite connection if open.
 */
function closeDatabase() {
    if (dbInstance) {
        dbInstance.close();
        dbInstance = null;
    }
}

/**
 * Executes a lightweight health query to confirm database responsiveness.
 */
function checkDatabaseHealth() {
    const db = getDb();
    const row = db.prepare('SELECT 1 AS ok').get();
    return row && row.ok === 1;
}

function mapUser(row) {
    if (!row) {
        return null;
    }
    const user = {
        id: row.id,
        name: row.name,
        email: row.email,
        role: row.role,
        createdAt: row.created_at
    };
    if (row.updated_at) {
        user.updatedAt = row.updated_at;
    }
    return user;
}

function mapProduct(row) {
    if (!row) {
        return null;
    }
    const product = {
        id: row.id,
        name: row.name,
        category: row.category,
        price: row.price,
        inStock: Boolean(row.in_stock),
        createdAt: row.created_at
    };
    if (row.updated_at) {
        product.updatedAt = row.updated_at;
    }
    return product;
}

function mapOrder(row) {
    if (!row) {
        return null;
    }
    const order = {
        id: row.id,
        userId: row.user_id,
        productId: row.product_id,
        quantity: row.quantity,
        totalPrice: row.total_price,
        status: row.status,
        createdAt: row.created_at
    };
    if (row.updated_at) {
        order.updatedAt = row.updated_at;
    }
    return order;
}

/**
 * Translates SQLite unique/foreign-key constraint errors into semantic HTTP ApiErrors.
 */
function rethrowConstraintError(err, { duplicateMessage, foreignKeyMessage } = {}) {
    if (err && err.code === 'ERR_SQLITE_ERROR') {
        const msg = String(err.message || '');
        if (err.errcode === 2067 || msg.includes('UNIQUE constraint failed')) {
            throw new ApiError(409, duplicateMessage || 'Resource already exists', {
                code: 'CONFLICT'
            });
        }
        if (err.errcode === 787 || err.errcode === 1811 || msg.includes('FOREIGN KEY constraint failed')) {
            throw new ApiError(
                409,
                foreignKeyMessage || 'Cannot modify or delete resource referenced by existing records',
                {
                    code: 'RESOURCE_IN_USE'
                }
            );
        }
    }
    throw err;
}

module.exports = {
    DEFAULT_SEED_PASSWORD,
    getDb,
    resetDatabase,
    closeDatabase,
    checkDatabaseHealth,
    mapUser,
    mapProduct,
    mapOrder,
    rethrowConstraintError
};
