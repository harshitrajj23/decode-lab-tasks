const express = require('express');
const { buildOpenApiSpec } = require('../docs/openapi');

const router = express.Router();

const DOCS_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>DecodeLabs Project 1 — Interactive API Docs</title>
  <style>
    :root {
      color-scheme: dark;
      --bg: #0f172a;
      --panel: #1e293b;
      --border: #334155;
      --text: #e2e8f0;
      --muted: #94a3b8;
      --accent: #38bdf8;
      --get: #22c55e;
      --post: #f59e0b;
      --put: #60a5fa;
      --delete: #ef4444;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0; font-family: ui-sans-serif, system-ui, -apple-system, sans-serif;
      background: var(--bg); color: var(--text); line-height: 1.5;
    }
    header {
      padding: 20px 24px; border-bottom: 1px solid var(--border);
      display: flex; flex-wrap: wrap; gap: 16px; justify-content: space-between; align-items: center;
      background: #0b1120;
    }
    h1 { margin: 0; font-size: 1.25rem; }
    .sub { color: var(--muted); font-size: 0.875rem; }
    .layout {
      display: grid; grid-template-columns: 360px 1fr; min-height: calc(100vh - 82px);
    }
    @media (max-width: 900px) { .layout { grid-template-columns: 1fr; } }
    aside {
      border-right: 1px solid var(--border); padding: 16px; overflow-y: auto;
    }
    main { padding: 20px 24px; overflow-y: auto; }
    .card {
      background: var(--panel); border: 1px solid var(--border); border-radius: 10px;
      padding: 16px; margin-bottom: 16px;
    }
    .ep-btn {
      width: 100%; text-align: left; background: transparent; border: 1px solid var(--border);
      color: var(--text); border-radius: 8px; padding: 10px; margin-bottom: 8px; cursor: pointer;
      display: flex; gap: 8px; align-items: center; font-size: 0.85rem;
    }
    .ep-btn:hover, .ep-btn.active { border-color: var(--accent); background: rgba(56,189,248,0.08); }
    .method {
      font-weight: 700; font-size: 0.72rem; padding: 2px 7px; border-radius: 4px;
      min-width: 54px; text-align: center; color: #0f172a; text-transform: uppercase;
    }
    .GET { background: var(--get); }
    .POST { background: var(--post); }
    .PUT { background: var(--put); }
    .DELETE { background: var(--delete); color: #fff; }
    label { display: block; font-size: 0.8rem; color: var(--muted); margin: 10px 0 4px; }
    input, textarea {
      width: 100%; background: #0f172a; color: var(--text); border: 1px solid var(--border);
      border-radius: 6px; padding: 8px 10px; font-family: ui-monospace, monospace; font-size: 0.85rem;
    }
    textarea { min-height: 130px; resize: vertical; }
    .btn {
      background: var(--accent); color: #0f172a; font-weight: 700; border: none;
      border-radius: 6px; padding: 9px 14px; cursor: pointer; margin-top: 12px;
    }
    .btn.secondary {
      background: transparent; color: var(--accent); border: 1px solid var(--accent); margin-left: 8px;
    }
    pre {
      background: #0b1120; border: 1px solid var(--border); border-radius: 8px;
      padding: 12px; overflow-x: auto; font-size: 0.82rem;
    }
    a { color: var(--accent); }
  </style>
</head>
<body>
  <header>
    <div>
      <h1>DecodeLabs Backend Project 1 — API Explorer</h1>
      <div class="sub">OpenAPI 3.0.3 Spec: <a href="/openapi.json" target="_blank">/openapi.json</a></div>
    </div>
    <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
      <input id="token" placeholder="Bearer JWT token" style="width:280px;" />
      <button class="btn secondary" style="margin:0" onclick="demoLogin()">Demo Login (Harshit)</button>
    </div>
  </header>
  <div class="layout">
    <aside id="endpoints"></aside>
    <main>
      <div class="card">
        <div id="selectedTitle" style="font-weight:700; font-size:1.05rem;">Select an endpoint</div>
        <div id="selectedSummary" class="sub"></div>
        <label>Request Path (edit path/query params)</label>
        <input id="reqPath" value="/health" />
        <label>Idempotency-Key (optional, for POST)</label>
        <input id="idemKey" placeholder="e.g. order-retry-001" />
        <label>JSON Request Body</label>
        <textarea id="reqBody" placeholder="{}"></textarea>
        <button class="btn" onclick="sendRequest()">Send Request</button>
      </div>
      <div class="card">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <strong>Response</strong>
          <span id="respMeta" class="sub">No request sent yet</span>
        </div>
        <pre id="respOut">{}</pre>
      </div>
    </main>
  </div>
  <script>
    let spec = null;
    let currentMethod = 'GET';

    function sampleFromSchema(schema) {
      if (!schema || !spec) return {};
      if (schema.$ref) {
        const name = schema.$ref.split('/').pop();
        return sampleFromSchema(spec.components.schemas[name]);
      }
      if (schema.type === 'object' && schema.properties) {
        const out = {};
        for (const [k, v] of Object.entries(schema.properties)) {
          if (v.example !== undefined) out[k] = v.example;
          else if (v.default !== undefined) out[k] = v.default;
          else if (v.type === 'string') out[k] = '';
          else if (v.type === 'integer' || v.type === 'number') out[k] = 1;
          else if (v.type === 'boolean') out[k] = true;
        }
        return out;
      }
      return {};
    }

    async function loadSpec() {
      const res = await fetch('/openapi.json');
      spec = await res.json();
      const container = document.getElementById('endpoints');
      container.innerHTML = '';
      for (const [p, methods] of Object.entries(spec.paths)) {
        for (const [m, op] of Object.entries(methods)) {
          const btn = document.createElement('button');
          btn.className = 'ep-btn';
          const upper = m.toUpperCase();
          btn.innerHTML = '<span class="method ' + upper + '">' + upper + '</span><span>' + p + '</span>';
          btn.onclick = () => selectEndpoint(upper, p, op, btn);
          container.appendChild(btn);
        }
      }
    }

    function selectEndpoint(method, path, op, el) {
      document.querySelectorAll('.ep-btn').forEach(b => b.classList.remove('active'));
      el.classList.add('active');
      currentMethod = method;
      document.getElementById('selectedTitle').textContent = method + ' ' + path;
      document.getElementById('selectedSummary').textContent = op.summary || '';
      document.getElementById('reqPath').value = path.replace('{id}', '1');
      const reqSchema = op.requestBody && op.requestBody.content && op.requestBody.content['application/json'] && op.requestBody.content['application/json'].schema;
      document.getElementById('reqBody').value = reqSchema ? JSON.stringify(sampleFromSchema(reqSchema), null, 2) : '';
    }

    async function demoLogin() {
      const res = await fetch('/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'harshit@decodelabs.tech', password: 'DecodeLabs@2026' })
      });
      const data = await res.json();
      if (data.token) {
        document.getElementById('token').value = data.token;
      }
      document.getElementById('respMeta').textContent = 'Status: ' + res.status;
      document.getElementById('respOut').textContent = JSON.stringify(data, null, 2);
    }

    async function sendRequest() {
      const path = document.getElementById('reqPath').value.trim();
      const token = document.getElementById('token').value.trim();
      const idemKey = document.getElementById('idemKey').value.trim();
      const rawBody = document.getElementById('reqBody').value.trim();
      const headers = {};
      if (token) headers['Authorization'] = 'Bearer ' + token;
      if (idemKey && currentMethod === 'POST') headers['Idempotency-Key'] = idemKey;
      const opts = { method: currentMethod, headers };
      if ((currentMethod === 'POST' || currentMethod === 'PUT') && rawBody) {
        headers['Content-Type'] = 'application/json';
        opts.body = rawBody;
      }
      const res = await fetch(path, opts);
      const text = await res.text();
      const replayed = res.headers.get('Idempotent-Replayed');
      document.getElementById('respMeta').textContent =
        'Status: ' + res.status + (replayed ? ' (Idempotent-Replayed: true)' : '');
      try {
        document.getElementById('respOut').textContent = text ? JSON.stringify(JSON.parse(text), null, 2) : '(No Content)';
      } catch {
        document.getElementById('respOut').textContent = text;
      }
    }

    loadSpec();
  </script>
</body>
</html>`;

router.get('/openapi.json', (req, res) => {
    const protocol = req.protocol || 'http';
    const host = req.get('host');
    const serverUrl = host ? `${protocol}://${host}` : undefined;
    res.status(200).json(buildOpenApiSpec(serverUrl));
});

router.get('/docs', (req, res) => {
    res.status(200).type('html').send(DOCS_HTML);
});

module.exports = router;
