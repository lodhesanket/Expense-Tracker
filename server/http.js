const DEFAULT_ORIGINS = [
  'https://localhost',
  'capacitor://localhost',
  'http://localhost',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
];

export function applyCors(req, res) {
  const origin = req.headers.origin;
  const configuredOrigins = process.env.APP_ORIGINS
    ? process.env.APP_ORIGINS.split(',').map((value) => value.trim()).filter(Boolean)
    : DEFAULT_ORIGINS;

  if (origin && !configuredOrigins.includes(origin)) {
    sendJson(res, 403, { error: 'This app origin is not allowed.' });
    return false;
  }

  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return false;
  }
  return true;
}

export function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

export function sendHtml(res, status, html) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(html);
}

export function requireMethod(req, res, allowedMethod) {
  if (req.method === allowedMethod) {
    return true;
  }
  res.setHeader('Allow', `${allowedMethod}, OPTIONS`);
  sendJson(res, 405, { error: 'Method not allowed.' });
  return false;
}

export function readJsonBody(req, res) {
  if (!String(req.headers['content-type'] ?? '').includes('application/json')) {
    sendJson(res, 415, { error: 'Send a JSON request body.' });
    return null;
  }
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    sendJson(res, 400, { error: 'Request body must be a JSON object.' });
    return null;
  }
  return req.body;
}
