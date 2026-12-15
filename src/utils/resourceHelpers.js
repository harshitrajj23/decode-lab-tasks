const { getDb } = require('../db/database');
const { ApiError } = require('../middleware/errorHandler');
const { parsePositiveInt } = require('./validation');

const ALLOWED_TABLES = new Set(['users', 'products', 'orders']);

/**
 * Parses a positive integer ID and fetches the matching row from SQLite or throws 404.
 * @param {'users'|'products'|'orders'} table
 * @param {unknown} rawId
 * @param {string} resourceName
 * @param {string} [fieldName]
 * @returns {{ id: number, row: Record<string, any> }}
 */
function findRowByIdOrThrow(table, rawId, resourceName, fieldName = 'id') {
    if (!ALLOWED_TABLES.has(table)) {
        throw new Error(`Unsupported table lookup: ${table}`);
    }

    const id = parsePositiveInt(rawId, fieldName);
    const db = getDb();
    const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id);

    if (!row) {
        throw new ApiError(404, `${resourceName} with id ${id} was not found`, {
            code: `${resourceName.toUpperCase()}_NOT_FOUND`
        });
    }

    return { id, row };
}

module.exports = {
    findRowByIdOrThrow
};
