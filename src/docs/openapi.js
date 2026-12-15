const {
    ORDER_STATUSES,
    registerSchema,
    loginSchema,
    userWriteSchema,
    productWriteSchema,
    orderWriteSchema
} = require('../schemas/apiSchemas');

function jsonContent(schemaRefOrObject) {
    return {
        'application/json': {
            schema: schemaRefOrObject
        }
    };
}

function errorResponse(description) {
    return {
        description,
        content: jsonContent({ $ref: '#/components/schemas/ErrorResponse' })
    };
}

const idPathParam = {
    name: 'id',
    in: 'path',
    required: true,
    schema: { type: 'integer', minimum: 1 },
    description: 'Positive integer resource ID'
};

const idempotencyHeaderParam = {
    name: 'Idempotency-Key',
    in: 'header',
    required: false,
    schema: { type: 'string', maxLength: 128 },
    description: 'Optional unique key to safely deduplicate POST retries'
};

/**
 * Builds the OpenAPI 3.0.3 specification directly from runtime schemas.
 * @param {string} [serverUrl]
 */
function buildOpenApiSpec(serverUrl = 'http://localhost:3000') {
    return {
        openapi: '3.0.3',
        info: {
            title: 'DecodeLabs Backend Project 1 — REST API',
            version: '2.0.0',
            description:
                'Stateless REST API with SQLite persistence, Bearer JWT auth, schema validation, Idempotency-Key support, and OpenAPI documentation.'
        },
        servers: [{ url: serverUrl, description: 'Local server' }],
        components: {
            securitySchemes: {
                bearerAuth: {
                    type: 'http',
                    scheme: 'bearer',
                    bearerFormat: 'JWT'
                }
            },
            schemas: {
                RegisterRequest: registerSchema.toOpenApi(),
                LoginRequest: loginSchema.toOpenApi(),
                UserWriteRequest: userWriteSchema.toOpenApi(),
                ProductWriteRequest: productWriteSchema.toOpenApi(),
                OrderWriteRequest: orderWriteSchema.toOpenApi(),
                User: {
                    type: 'object',
                    properties: {
                        id: { type: 'integer', example: 1 },
                        name: { type: 'string', example: 'Harshit' },
                        email: { type: 'string', format: 'email', example: 'harshit@decodelabs.tech' },
                        role: { type: 'string', example: 'backend_engineer' },
                        createdAt: { type: 'string', format: 'date-time' },
                        updatedAt: { type: 'string', format: 'date-time' }
                    }
                },
                Product: {
                    type: 'object',
                    properties: {
                        id: { type: 'integer', example: 1 },
                        name: { type: 'string', example: 'Mechanical Keyboard' },
                        category: { type: 'string', example: 'Hardware' },
                        price: { type: 'number', example: 129.99 },
                        inStock: { type: 'boolean', example: true },
                        createdAt: { type: 'string', format: 'date-time' },
                        updatedAt: { type: 'string', format: 'date-time' }
                    }
                },
                Order: {
                    type: 'object',
                    properties: {
                        id: { type: 'integer', example: 1 },
                        userId: { type: 'integer', example: 1 },
                        productId: { type: 'integer', example: 1 },
                        quantity: { type: 'integer', example: 2 },
                        totalPrice: { type: 'number', example: 259.98 },
                        status: { type: 'string', enum: ORDER_STATUSES, example: 'confirmed' },
                        createdAt: { type: 'string', format: 'date-time' },
                        updatedAt: { type: 'string', format: 'date-time' }
                    }
                },
                ErrorResponse: {
                    type: 'object',
                    properties: {
                        status: { type: 'string', example: 'error' },
                        error: {
                            type: 'object',
                            properties: {
                                code: { type: 'string', example: 'VALIDATION_ERROR' },
                                message: { type: 'string', example: 'Request validation failed' },
                                details: {
                                    type: 'array',
                                    items: {
                                        type: 'object',
                                        properties: {
                                            field: { type: 'string' },
                                            message: { type: 'string' }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        },
        paths: {
            '/': {
                get: {
                    tags: ['System'],
                    summary: 'API metadata and endpoint directory',
                    responses: {
                        200: { description: 'Service running' }
                    }
                }
            },
            '/health': {
                get: {
                    tags: ['System'],
                    summary: 'Database connectivity and instance health check',
                    responses: {
                        200: { description: 'Healthy' },
                        503: errorResponse('Database unavailable')
                    }
                }
            },
            '/auth/register': {
                post: {
                    tags: ['Auth'],
                    summary: 'Register a new member account and issue a Bearer JWT',
                    requestBody: {
                        required: true,
                        content: jsonContent({ $ref: '#/components/schemas/RegisterRequest' })
                    },
                    responses: {
                        201: { description: 'Registered successfully' },
                        400: errorResponse('Validation failed'),
                        409: errorResponse('Email already exists')
                    }
                }
            },
            '/auth/login': {
                post: {
                    tags: ['Auth'],
                    summary: 'Authenticate credentials and return a Bearer JWT',
                    requestBody: {
                        required: true,
                        content: jsonContent({ $ref: '#/components/schemas/LoginRequest' })
                    },
                    responses: {
                        200: { description: 'Authenticated' },
                        400: errorResponse('Validation failed'),
                        401: errorResponse('Invalid credentials')
                    }
                }
            },
            '/auth/me': {
                get: {
                    tags: ['Auth'],
                    summary: 'Return currently authenticated user profile from JWT',
                    security: [{ bearerAuth: [] }],
                    responses: {
                        200: { description: 'Current user profile' },
                        401: errorResponse('Missing or invalid Bearer token')
                    }
                }
            },
            '/users': {
                get: {
                    tags: ['Users'],
                    summary: 'List all users (privileged roles only)',
                    security: [{ bearerAuth: [] }],
                    parameters: [
                        {
                            name: 'role',
                            in: 'query',
                            required: false,
                            schema: { type: 'string' }
                        }
                    ],
                    responses: {
                        200: { description: 'Users list' },
                        400: errorResponse('Invalid query'),
                        401: errorResponse('Unauthorized'),
                        403: errorResponse('Forbidden')
                    }
                },
                post: {
                    tags: ['Users'],
                    summary: 'Create a user (privileged roles only)',
                    security: [{ bearerAuth: [] }],
                    parameters: [idempotencyHeaderParam],
                    requestBody: {
                        required: true,
                        content: jsonContent({ $ref: '#/components/schemas/UserWriteRequest' })
                    },
                    responses: {
                        201: { description: 'User created' },
                        400: errorResponse('Validation failed'),
                        401: errorResponse('Unauthorized'),
                        403: errorResponse('Forbidden'),
                        409: errorResponse('Duplicate email or Idempotency-Key conflict')
                    }
                }
            },
            '/users/{id}': {
                get: {
                    tags: ['Users'],
                    summary: 'Fetch user by ID (self or privileged role)',
                    security: [{ bearerAuth: [] }],
                    parameters: [idPathParam],
                    responses: {
                        200: { description: 'User fetched' },
                        400: errorResponse('Invalid ID'),
                        401: errorResponse('Unauthorized'),
                        403: errorResponse('Forbidden'),
                        404: errorResponse('User not found')
                    }
                },
                put: {
                    tags: ['Users'],
                    summary: 'Replace user by ID (self or privileged role)',
                    security: [{ bearerAuth: [] }],
                    parameters: [idPathParam],
                    requestBody: {
                        required: true,
                        content: jsonContent({ $ref: '#/components/schemas/UserWriteRequest' })
                    },
                    responses: {
                        200: { description: 'User updated' },
                        400: errorResponse('Validation failed'),
                        401: errorResponse('Unauthorized'),
                        403: errorResponse('Forbidden'),
                        404: errorResponse('User not found'),
                        409: errorResponse('Duplicate email')
                    }
                },
                delete: {
                    tags: ['Users'],
                    summary: 'Delete user by ID (self or privileged role)',
                    security: [{ bearerAuth: [] }],
                    parameters: [idPathParam],
                    responses: {
                        204: { description: 'User deleted' },
                        400: errorResponse('Invalid ID'),
                        401: errorResponse('Unauthorized'),
                        403: errorResponse('Forbidden'),
                        404: errorResponse('User not found'),
                        409: errorResponse('User has existing orders')
                    }
                }
            },
            '/products': {
                get: {
                    tags: ['Products'],
                    summary: 'List products (public catalog)',
                    parameters: [
                        { name: 'category', in: 'query', required: false, schema: { type: 'string' } },
                        { name: 'inStock', in: 'query', required: false, schema: { type: 'boolean' } }
                    ],
                    responses: {
                        200: { description: 'Products list' },
                        400: errorResponse('Invalid query parameter')
                    }
                },
                post: {
                    tags: ['Products'],
                    summary: 'Create product (privileged roles only)',
                    security: [{ bearerAuth: [] }],
                    parameters: [idempotencyHeaderParam],
                    requestBody: {
                        required: true,
                        content: jsonContent({ $ref: '#/components/schemas/ProductWriteRequest' })
                    },
                    responses: {
                        201: { description: 'Product created' },
                        400: errorResponse('Validation failed'),
                        401: errorResponse('Unauthorized'),
                        403: errorResponse('Forbidden'),
                        409: errorResponse('Idempotency-Key conflict')
                    }
                }
            },
            '/products/{id}': {
                get: {
                    tags: ['Products'],
                    summary: 'Fetch product by ID (public catalog)',
                    parameters: [idPathParam],
                    responses: {
                        200: { description: 'Product fetched' },
                        400: errorResponse('Invalid ID'),
                        404: errorResponse('Product not found')
                    }
                },
                put: {
                    tags: ['Products'],
                    summary: 'Replace product by ID (privileged roles only)',
                    security: [{ bearerAuth: [] }],
                    parameters: [idPathParam],
                    requestBody: {
                        required: true,
                        content: jsonContent({ $ref: '#/components/schemas/ProductWriteRequest' })
                    },
                    responses: {
                        200: { description: 'Product updated' },
                        400: errorResponse('Validation failed'),
                        401: errorResponse('Unauthorized'),
                        403: errorResponse('Forbidden'),
                        404: errorResponse('Product not found')
                    }
                },
                delete: {
                    tags: ['Products'],
                    summary: 'Delete product by ID (privileged roles only)',
                    security: [{ bearerAuth: [] }],
                    parameters: [idPathParam],
                    responses: {
                        204: { description: 'Product deleted' },
                        400: errorResponse('Invalid ID'),
                        401: errorResponse('Unauthorized'),
                        403: errorResponse('Forbidden'),
                        404: errorResponse('Product not found'),
                        409: errorResponse('Product referenced by existing orders')
                    }
                }
            },
            '/orders': {
                get: {
                    tags: ['Orders'],
                    summary: 'List orders (privileged roles see all; members see their own)',
                    security: [{ bearerAuth: [] }],
                    parameters: [
                        { name: 'userId', in: 'query', required: false, schema: { type: 'integer' } },
                        {
                            name: 'status',
                            in: 'query',
                            required: false,
                            schema: { type: 'string', enum: ORDER_STATUSES }
                        }
                    ],
                    responses: {
                        200: { description: 'Orders list' },
                        400: errorResponse('Invalid query parameter'),
                        401: errorResponse('Unauthorized'),
                        403: errorResponse('Forbidden')
                    }
                },
                post: {
                    tags: ['Orders'],
                    summary: 'Create an order with optional Idempotency-Key deduplication',
                    security: [{ bearerAuth: [] }],
                    parameters: [idempotencyHeaderParam],
                    requestBody: {
                        required: true,
                        content: jsonContent({ $ref: '#/components/schemas/OrderWriteRequest' })
                    },
                    responses: {
                        201: { description: 'Order created' },
                        400: errorResponse('Validation failed or product out of stock'),
                        401: errorResponse('Unauthorized'),
                        403: errorResponse('Forbidden'),
                        404: errorResponse('User or product not found'),
                        409: errorResponse('Idempotency-Key conflict')
                    }
                }
            },
            '/orders/{id}': {
                get: {
                    tags: ['Orders'],
                    summary: 'Fetch order by ID (owner or privileged role)',
                    security: [{ bearerAuth: [] }],
                    parameters: [idPathParam],
                    responses: {
                        200: { description: 'Order fetched' },
                        400: errorResponse('Invalid ID'),
                        401: errorResponse('Unauthorized'),
                        403: errorResponse('Forbidden'),
                        404: errorResponse('Order not found')
                    }
                },
                put: {
                    tags: ['Orders'],
                    summary: 'Replace order by ID (owner or privileged role)',
                    security: [{ bearerAuth: [] }],
                    parameters: [idPathParam],
                    requestBody: {
                        required: true,
                        content: jsonContent({ $ref: '#/components/schemas/OrderWriteRequest' })
                    },
                    responses: {
                        200: { description: 'Order updated' },
                        400: errorResponse('Validation failed or product out of stock'),
                        401: errorResponse('Unauthorized'),
                        403: errorResponse('Forbidden'),
                        404: errorResponse('Order, user, or product not found')
                    }
                },
                delete: {
                    tags: ['Orders'],
                    summary: 'Delete order by ID (owner or privileged role)',
                    security: [{ bearerAuth: [] }],
                    parameters: [idPathParam],
                    responses: {
                        204: { description: 'Order deleted' },
                        400: errorResponse('Invalid ID'),
                        401: errorResponse('Unauthorized'),
                        403: errorResponse('Forbidden'),
                        404: errorResponse('Order not found')
                    }
                }
            }
        }
    };
}

module.exports = {
    buildOpenApiSpec
};
