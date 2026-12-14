const http = require('http');
const path = require('path');
const fs = require('fs');

// Auto-load root .env into process.env before initialization
const rootEnvPath = path.resolve(__dirname, '.env');
if (fs.existsSync(rootEnvPath)) {
  const envContent = fs.readFileSync(rootEnvPath, 'utf8');
  for (const line of envContent.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const idx = trimmed.indexOf('=');
    if (idx !== -1) {
      const key = trimmed.slice(0, idx).trim();
      let val = trimmed.slice(idx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (process.env[key] === undefined || process.env[key] === '') {
        process.env[key] = val;
      }
    }
  }
}

// Sanitize DATABASE_URL if present in environment to prevent pg-connection-string sslmode=require override
if (process.env.DATABASE_URL) {
  process.env.DATABASE_URL = process.env.DATABASE_URL.replace(/([?&])sslmode=[^&]*(&|$)/gi, (m, p, s) => {
    if (p === '?' && s === '&') return '?';
    if (p === '?' && s === '') return '';
    if (p === '&') return s;
    return '';
  });
}

const PORT = parseInt(process.env.PORT || '9000', 10);

const mimeTypes = {
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
};

function serveStaticImage(req, res) {
  const rawUrl = req.url || '';
  if (rawUrl.includes('\0') || rawUrl.includes('%00') || rawUrl.includes('\\') || rawUrl.includes('%5c') || rawUrl.includes('%5C')) {
    return false;
  }

  let urlPath = rawUrl.split('?')[0];
  try {
    urlPath = decodeURIComponent(urlPath);
  } catch {
    return false;
  }

  if (urlPath.includes('\0') || urlPath.includes('\\')) {
    return false;
  }

  const isFaviconIco = urlPath === '/favicon.ico' || urlPath === '/app/favicon.ico';
  const isAppleTouchIcon = urlPath === '/apple-touch-icon.png' || urlPath === '/app/apple-touch-icon.png';
  const isFaviconPng =
    urlPath === '/favicon.png' ||
    urlPath === '/app/favicon.png' ||
    urlPath === '/stripe-icon.png' ||
    urlPath === '/app/stripe-icon.png';

  const isImageRequest = 
    isFaviconIco ||
    isAppleTouchIcon ||
    isFaviconPng ||
    urlPath.startsWith('/images/') || 
    urlPath.startsWith('/app/images/') || 
    urlPath.startsWith('/admin/images/') ||
    urlPath.startsWith('/app/admin/images/');

  if (!isImageRequest) {
    return false;
  }

  let cleanPath = isFaviconIco
    ? '/images/favicon.ico'
    : isAppleTouchIcon
      ? '/images/apple-touch-icon.png'
      : isFaviconPng
        ? '/images/stripe-icon.png'
        : urlPath.replace(/^\/app/, '').replace(/^\/admin/, '');
  if (cleanPath === '/images/cartridge.png') {
    cleanPath = '/images/peptech/cartridge.webp';
  }

  const normalized = path.posix.normalize(cleanPath);
  if (normalized.includes('..') || !normalized.startsWith('/images/')) {
    return false;
  }

  const ext = path.extname(normalized).toLowerCase();
  if (!ext || !mimeTypes[ext]) {
    return false;
  }

  const cleanPathsToTry = [normalized];
  if (normalized.endsWith('.png') || normalized.endsWith('.jpg')) {
    cleanPathsToTry.push(normalized.replace(/\.(png|jpg)$/, '.webp'));
  }

  const baseDirs = [
    path.resolve(__dirname, 'storefront/public'),
    path.resolve(__dirname, 'backend/apps/backend/public'),
    path.resolve(__dirname, 'backend/apps/backend/public/admin'),
    path.resolve(__dirname, 'app'),
    path.resolve(__dirname, 'dist/public'),
    path.resolve(__dirname, 'dist/public/admin'),
    path.resolve(__dirname, 'dist/app'),
    path.resolve(__dirname, 'public'),
  ];

  let filePath = null;
  for (const cPath of cleanPathsToTry) {
    const extCandidate = path.extname(cPath).toLowerCase();
    if (!mimeTypes[extCandidate]) continue;
    const relPath = cPath.replace(/^\/+/, '');
    for (const bDir of baseDirs) {
      const resolvedBase = path.resolve(bDir);
      const candidate = path.resolve(resolvedBase, relPath);
      if (!candidate.startsWith(resolvedBase + path.sep)) {
        continue;
      }
      try {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          filePath = candidate;
          break;
        }
      } catch {}
    }
    if (filePath) break;
  }

  const targetPath = filePath;

  if (targetPath) {
    const targetExt = path.extname(targetPath).toLowerCase();
    if (!mimeTypes[targetExt]) {
      return false;
    }
    const projectRoot = path.resolve(__dirname);
    if (!targetPath.startsWith(projectRoot + path.sep)) {
      return false;
    }

    res.writeHead(200, {
      'Content-Type': mimeTypes[targetExt] || 'image/webp',
      'Cache-Control': 'public, max-age=86400',
      'Access-Control-Allow-Origin': '*',
    });
    if (req.method === 'HEAD') {
      res.end();
      return true;
    }
    fs.createReadStream(targetPath).pipe(res);
    return true;
  }

  return false;
}

console.log('----------------------------------------------------');
console.log('[PEPTECH] PEPTECH Medusa 2.0 Unified Server Booting...');
console.log(`[PEPTECH] Node.js Version: ${process.version}, PID: ${process.pid}`);
console.log(`[PEPTECH] Single Unified Port: ${PORT}`);
console.log('----------------------------------------------------');

process.on('uncaughtException', (err) => {
  console.error('[PEPTECH FATAL] Uncaught Exception:', err);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('[PEPTECH FATAL] Unhandled Rejection at:', promise, 'reason:', reason);
});

process.on('exit', (code) => {
  console.log(`[PEPTECH] Process exiting with code: ${code}`);
});

let medusaHandler = null;

// 1. Create main server and listen IMMEDIATELY on PORT (< 5ms)
const server = http.createServer((req, res) => {
  // Handle static product and admin images with high performance
  if (serveStaticImage(req, res)) {
    return;
  }

  // Prevent browsers from serving cached Admin SPA HTML after rebuilds
  const cleanUrlPath = (req.url || '').split('?')[0];
  if (
    (cleanUrlPath === '/app' || cleanUrlPath.startsWith('/app/')) &&
    !cleanUrlPath.startsWith('/app/assets/') &&
    !cleanUrlPath.startsWith('/app/images/') &&
    !cleanUrlPath.startsWith('/app/static/') &&
    !cleanUrlPath.endsWith('.webp') &&
    !cleanUrlPath.endsWith('.png') &&
    !cleanUrlPath.endsWith('.ico') &&
    !cleanUrlPath.endsWith('.js') &&
    !cleanUrlPath.endsWith('.css')
  ) {
    delete req.headers['if-none-match'];
    delete req.headers['if-modified-since'];
    const noStoreValue = 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0';
    res.setHeader('Cache-Control', noStoreValue);
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    const origWriteHead = res.writeHead.bind(res);
    res.writeHead = function (statusCode, statusMessage, headers) {
      res.removeHeader('ETag');
      res.removeHeader('Last-Modified');
      res.setHeader('Cache-Control', noStoreValue);
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      const hdrObj =
        typeof statusMessage === 'object' && statusMessage !== null
          ? statusMessage
          : typeof headers === 'object' && headers !== null
            ? headers
            : null;
      if (hdrObj) {
        delete hdrObj['ETag'];
        delete hdrObj['etag'];
        delete hdrObj['Last-Modified'];
        delete hdrObj['last-modified'];
        hdrObj['Cache-Control'] = noStoreValue;
      }
      return origWriteHead(statusCode, statusMessage, headers);
    };
  }

  // If Medusa is ready, pass request directly to Medusa in-memory
  if (medusaHandler) {
    medusaHandler(req, res);
    return;
  }

  // Health check during startup
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('PEPTECH Gateway OK (Medusa engine initializing)');
    return;
  }

  // HTML page request during startup: show stylish splash with 3s refresh
  const isHtml = req.headers.accept && req.headers.accept.includes('text/html');
  if (isHtml || req.url === '/' || req.url === '/app') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Retry-After': '3' });
    res.end(`<!DOCTYPE html>
<html>
<head>
  <meta http-equiv="refresh" content="3">
  <title>PEPTECH® Admin - Initializing...</title>
  <link rel="icon" type="image/x-icon" href="/favicon.ico">
  <link rel="icon" type="image/png" sizes="512x512" href="/images/stripe-icon.png">
  <link rel="apple-touch-icon" href="/images/stripe-icon.png">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #0B1F3A; color: #FFFFFF; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; }
    .card { text-align: center; padding: 48px 40px; background: rgba(255,255,255,0.04); border-radius: 16px; border: 1px solid rgba(22,166,163,0.3); max-width: 420px; box-shadow: 0 8px 32px rgba(0,0,0,0.4); }
    .logo { font-size: 28px; font-weight: 800; letter-spacing: 2px; color: #FFFFFF; margin-bottom: 24px; }
    .logo span { color: #16A6A3; }
    .spinner { margin: 24px auto; width: 40px; height: 40px; border: 3px solid rgba(22,166,163,0.15); border-top-color: #16A6A3; border-radius: 50%; animation: spin 0.8s infinite linear; }
    @keyframes spin { to { transform: rotate(360deg); } }
    h2 { font-size: 18px; margin: 0 0 8px; color: #E2E8F0; font-weight: 600; }
    p { font-size: 13px; color: #94A3B8; margin: 0; line-height: 1.5; }
  </style>
</head>
<body>
  <div class="card">
    <div class="logo">PEPTECH<span>®</span></div>
    <div class="spinner"></div>
    <h2>Starting Application Services</h2>
    <p>Initializing secure Medusa 2.0 engine and database connections. This page will refresh automatically...</p>
  </div>
</body>
</html>`);
    return;
  }

  // API calls during boot: wait up to 45 seconds for medusaHandler
  const startTime = Date.now();
  const poll = setInterval(() => {
    if (medusaHandler) {
      clearInterval(poll);
      medusaHandler(req, res);
    } else if (Date.now() - startTime > 45000) {
      clearInterval(poll);
      if (!res.headersSent) {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Server initializing, please retry.' }));
      }
    }
  }, 200);
});

// Call listen() immediately to satisfy LiteSpeed's 3-second watchdog
server.listen(PORT, '0.0.0.0', () => {
  console.log(`[PEPTECH] Server listening on port ${PORT} (LiteSpeed watchdog satisfied!)`);
});

// 2. Intercept subsequent http.Server.prototype.listen calls so Medusa attaches to our server
const originalListen = http.Server.prototype.listen;
http.Server.prototype.listen = function (...args) {
  if (this === server) {
    return originalListen.apply(this, args);
  }

  console.log('[PEPTECH] Medusa server created. Attaching handler to active port', PORT);
  medusaHandler = (req, res) => {
    this.emit('request', req, res);
  };

  process.nextTick(() => {
    this.emit('listening');
  });

  return this;
};

// 3. Boot Medusa backend in the same process
const backendDir = path.resolve(__dirname, 'backend/apps/backend');
process.chdir(backendDir);
require(path.join(backendDir, 'server.js'));
