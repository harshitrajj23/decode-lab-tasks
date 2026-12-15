const { s } = require('../utils/schema');

const ORDER_STATUSES = ['pending', 'confirmed', 'shipped', 'cancelled'];

const registerSchema = s.object({
    name: s.string({ min: 2, max: 100 }).example('Alice Johnson'),
    email: s.string({ min: 5, max: 150, format: 'email', lowercase: true }).example(
        'alice@decodelabs.tech'
    ),
    password: s
        .string({ min: 8, max: 128, trim: false })
        .describe('Minimum 8 characters')
        .example('StrongPass@2026')
});

const loginSchema = s.object({
    email: s.string({ min: 5, max: 150, format: 'email', lowercase: true }).example(
        'harshit@decodelabs.tech'
    ),
    password: s.string({ min: 1, max: 128, trim: false }).example('DecodeLabs@2026')
});

const userWriteSchema = s.object({
    name: s.string({ min: 2, max: 100 }).example('Alice Johnson'),
    email: s.string({ min: 5, max: 150, format: 'email', lowercase: true }).example(
        'alice@decodelabs.tech'
    ),
    role: s
        .string({ min: 2, max: 50 })
        .default('member')
        .describe('User role (e.g., member, developer, backend_engineer, admin)')
        .example('developer'),
    password: s
        .string({ min: 8, max: 128, trim: false })
        .optional()
        .describe('Optional password (required length >= 8 when provided)')
        .example('StrongPass@2026')
});

const productWriteSchema = s.object({
    name: s.string({ min: 2, max: 120 }).example('Mechanical Keyboard'),
    category: s.string({ min: 2, max: 60 }).example('Hardware'),
    price: s.number({ exclusiveMin: 0, precision: 2 }).example(129.99),
    inStock: s.boolean().default(true).example(true)
});

const orderWriteSchema = s.object({
    userId: s.integer({ min: 1 }).example(1),
    productId: s.integer({ min: 1 }).example(2),
    quantity: s.integer({ min: 1 }).example(2),
    status: s.string({ enum: ORDER_STATUSES }).default('pending').example('confirmed')
});

module.exports = {
    ORDER_STATUSES,
    registerSchema,
    loginSchema,
    userWriteSchema,
    productWriteSchema,
    orderWriteSchema
};
