# Backend Project 1 — Production-Ready Stateless REST API

Complete implementation of the **DecodeLabs Industrial Training Kit (Backend Project 1)** and its architectural next steps, built with **Node.js (v25)**, **Express.js (`^5.3.0`)**, built-in **SQLite (`node:sqlite`)**, and built-in **Crypto (`node:crypto`)**.

## Key Capabilities

1. **Persistent Relational Database (`node:sqlite`)**
   - SQLite persistence (`data/app.db` by default, configurable via `DB_PATH`) with WAL mode, `PRAGMA foreign_keys = ON`, and `busy_timeout`.
   - Automatic schema creation and initial seed data (`users`, `products`, `orders`, `idempotency_keys`).
2. **Stateless Bearer JWT Authentication & Role-Based Authorization**
   - Passwords hashed with `scrypt` + per-user random salt and verified with `crypto.timingSafeEqual`.
   - RFC 7519 `HS256` JWT tokens via `Authorization: Bearer <token>` (`401 Unauthorized` when missing/invalid/expired; `403 Forbidden` when lacking permission or ownership).
3. **`POST` Idempotency Keys (`Idempotency-Key`)**
   - Sending `Idempotency-Key` on `POST /orders`, `POST /products`, or `POST /users` deduplicates retries, returning the original response with `Idempotent-Replayed: true` (or `409 Conflict` if reused with a different payload).
4. **Declarative Schema Validation & OpenAPI 3.0.3 Documentation**
   - Single-source declarative schemas in `src/schemas/apiSchemas.js` drive both runtime validation (`400 Bad Request` with field-level details) and `GET /openapi.json`.
   - Interactive offline-ready API Explorer served at `GET /docs`.
5. **Horizontal Scaling & Operational Readiness**
   - Zero server-side session state ("Goldfish Server").
   - `/health` verifies live SQLite connectivity and returns `instanceId` and `pid`.
   - Graceful shutdown on `SIGINT`/`SIGTERM`, CORS headers, and request latency logging.

## Stack Justification (Express.js vs. FastAPI / Flask)

- **Node.js + Express.js** provides a non-blocking event loop suited for I/O-heavy JSON APIs and fine-grained middleware composition (`express.json()`, auth guards, idempotency, error handling).
- To close the manual-validation and manual-documentation trade-offs compared to FastAPI, this project adds a declarative schema layer (`src/utils/schema.js`) that powers both runtime validation and OpenAPI 3.0.3 generation (`src/docs/openapi.js`).

## Project Structure

```text
src/
├── app.js                     # Express setup, health/root routes, routers, error handlers
├── server.js                  # HTTP listener & graceful shutdown
├── db/
│   └── database.js            # SQLite connection, schema, seed data, row mappers
├── docs/
│   └── openapi.js             # OpenAPI 3.0.3 specification builder
├── middleware/
│   ├── auth.js                # Bearer JWT verification & role authorization
│   ├── cors.js                # Stateless CORS headers
│   ├── errorHandler.js        # ApiError, 404 handler, centralized JSON error handler
│   ├── idempotency.js         # Idempotency-Key deduplication for POST endpoints
│   └── logger.js              # Request/response latency logger
├── routes/
│   ├── auth.js                # /auth/register, /auth/login, /auth/me
│   ├── docs.js                # /openapi.json and /docs interactive UI
│   ├── orders.js              # /orders CRUD + ownership/stock checks
│   ├── products.js            # /products CRUD + public catalog filters
│   └── users.js               # /users CRUD + RBAC/self access rules
├── schemas/
│   └── apiSchemas.js          # Single-source schemas for payloads & OpenAPI
└── utils/
    ├── cryptoAuth.js          # scrypt password hashing & HS256 JWT helpers
    ├── resourceHelpers.js     # Safe SQLite ID lookup helper
    ├── schema.js              # Declarative schema builder
    └── validation.js          # Route param & query param parsers
tests/
└── api.test.js                # End-to-end HTTP integration test suite
```

## Getting Started

```bash
# Optional: configure environment variables (defaults work out of the box)
cp .env.example .env

# Start the server
npm start

# Start with auto-reload during development
npm run dev

# Run the automated integration tests
npm test
```

Once running:
- **Interactive API Docs:** `http://localhost:3000/docs`
- **OpenAPI JSON Spec:** `http://localhost:3000/openapi.json`
- **Health Check:** `http://localhost:3000/health`

## Seeded Demo Accounts (Development)

Both seeded users use the default demo password `DecodeLabs@2026` (override with `SEED_USER_PASSWORD`):

| Email | Role | Permissions |
| --- | --- | --- |
| `harshit@decodelabs.tech` | `backend_engineer` | Privileged: full access to `/users`, `/products`, `/orders` |
| `rahul@decodelabs.tech` | `developer` | Standard: public catalog, own user profile, own orders |

## API Endpoints & Access Control

### System & Docs (Public)
- `GET /` — API summary and endpoint directory (`200 OK`)
- `GET /health` — Live DB connectivity check (`200 OK`, `503 Service Unavailable`)
- `GET /openapi.json` — OpenAPI 3.0.3 specification (`200 OK`)
- `GET /docs` — Interactive API Explorer UI (`200 OK`)

### Auth
- `POST /auth/register` — Register a new `member` account and receive a JWT (`201`, `400`, `409`)
- `POST /auth/login` — Authenticate and receive a JWT (`200`, `400`, `401`)
- `GET /auth/me` — Fetch current user from Bearer JWT (`200`, `401`)

### Users (`/users`)
- `GET /users` — List all users (`?role=`), privileged roles only (`200`, `401`, `403`)
- `GET /users/:id` — Fetch user by ID, self or privileged role (`200`, `400`, `401`, `403`, `404`)
- `POST /users` — Create user, privileged roles only, supports `Idempotency-Key` (`201`, `400`, `401`, `403`, `409`)
- `PUT /users/:id` — Replace user, self or privileged role (`200`, `400`, `401`, `403`, `404`, `409`)
- `DELETE /users/:id` — Delete user, self or privileged role (`204`, `400`, `401`, `403`, `404`, `409`)

### Products (`/products`)
- `GET /products` — Public catalog (`?category=`, `?inStock=true|false`) (`200`, `400`)
- `GET /products/:id` — Public single product (`200`, `400`, `404`)
- `POST /products` — Create product, privileged roles only, supports `Idempotency-Key` (`201`, `400`, `401`, `403`, `409`)
- `PUT /products/:id` — Replace product, privileged roles only (`200`, `400`, `401`, `403`, `404`)
- `DELETE /products/:id` — Delete product, privileged roles only (`204`, `400`, `401`, `403`, `404`, `409`)

### Orders (`/orders`)
- `GET /orders` — List orders (`?userId=`, `?status=`), privileged see all, standard users see own (`200`, `400`, `401`, `403`)
- `GET /orders/:id` — Fetch order, owner or privileged (`200`, `400`, `401`, `403`, `404`)
- `POST /orders` — Create order, owner or privileged, supports `Idempotency-Key` (`201`, `400`, `401`, `403`, `404`, `409`)
- `PUT /orders/:id` — Replace order, owner or privileged (`200`, `400`, `401`, `403`, `404`)
- `DELETE /orders/:id` — Delete order, owner or privileged (`204`, `400`, `401`, `403`, `404`)

## Quick `curl` Walkthrough

```bash
# 1. Login as Harshit and capture JWT token
TOKEN=$(curl -s -X POST http://localhost:3000/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"harshit@decodelabs.tech","password":"DecodeLabs@2026"}' | node -e "const d = JSON.parse(require('fs').readFileSync(0,'utf8')); console.log(d.token)")

# 2. Fetch authenticated profile
curl -H "Authorization: Bearer $TOKEN" http://localhost:3000/auth/me

# 3. Create an order idempotently (safe to retry)
curl -i -X POST http://localhost:3000/orders \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: demo-order-001" \
  -d '{"userId":1,"productId":2,"quantity":2,"status":"confirmed"}'
```
