const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

// Auto-load root .env into process.env before build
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

console.log('[PEPTECH] Starting Medusa production build...');

const backendDir = path.resolve(__dirname, 'backend/apps/backend');


// 1. Build Medusa backend and admin dashboard inside backend directory
const cleanNodeOptions = (process.env.NODE_OPTIONS || '')
  .replace(/-r\s+ts-node\/register/g, '')
  .replace(/--require\s+ts-node\/register/g, '')
  .trim();

const buildEnv = {
  ...process.env,
  NODE_ENV: 'production',
};
if (cleanNodeOptions) {
  buildEnv.NODE_OPTIONS = cleanNodeOptions;
} else {
  delete buildEnv.NODE_OPTIONS;
}

// Purge stale caches and mirrored admin directories before building
const staleDirs = [
  path.join(backendDir, '.medusa/cache'),
  path.join(backendDir, '.medusa/client'),
  path.join(backendDir, 'public/admin'),
  path.join(backendDir, 'node_modules/.vite'),
  path.resolve(__dirname, 'app'),
  path.resolve(__dirname, 'dist'),
  path.resolve(__dirname, '.next'),
];
for (const dir of staleDirs) {
  if (fs.existsSync(dir)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

execSync('npm run build', {
  stdio: 'inherit',
  cwd: backendDir,
  env: buildEnv,
});

const serverDir = path.resolve(backendDir, '.medusa/server');

// 2. Sync shared storefront images into .medusa/server/public for local/runtime fallbacks
const imagesSource = path.resolve(__dirname, 'storefront/public/images');
if (fs.existsSync(serverDir) && fs.existsSync(imagesSource)) {
  const imagesTargets = [
    path.join(serverDir, 'public/images'),
    path.join(serverDir, 'public/admin/images'),
  ];
  for (const it of imagesTargets) {
    fs.mkdirSync(it, { recursive: true });
    fs.cpSync(imagesSource, it, { recursive: true });
  }
  console.log('[PEPTECH] Synced shared public images into .medusa/server.');
}

// 3. Prepare lightweight Hostinger preset entrypoints (dist & .next/standalone) without duplicating chunk assets
const distDir = path.resolve(__dirname, 'dist');
fs.mkdirSync(distDir, { recursive: true });

const rootIndex = path.resolve(__dirname, 'index.html');
const rootHtaccess = path.resolve(__dirname, '.htaccess');
if (fs.existsSync(rootIndex)) fs.copyFileSync(rootIndex, path.join(distDir, 'index.html'));
if (fs.existsSync(rootHtaccess)) fs.copyFileSync(rootHtaccess, path.join(distDir, '.htaccess'));

const entryScript = `const path = require('path');
require(path.resolve(__dirname, '../server.js'));
`;
fs.writeFileSync(path.join(distDir, 'index.js'), entryScript);
fs.writeFileSync(path.join(distDir, 'server.js'), entryScript);
fs.writeFileSync(path.join(distDir, 'package.json'), JSON.stringify({
  name: "peptech-dist",
  version: "1.0.0",
  private: true,
  main: "server.js",
  scripts: { "start": "node server.js" },
  dependencies: { "express": "^5.2.1" }
}, null, 2));

const standaloneDir = path.resolve(__dirname, '.next/standalone');
fs.mkdirSync(standaloneDir, { recursive: true });

const standaloneScript = `const path = require('path');
const backendDir = path.resolve(__dirname, '../../backend/apps/backend');
process.chdir(backendDir);
require(path.join(backendDir, 'server.js'));
`;
fs.writeFileSync(path.join(standaloneDir, 'server.js'), standaloneScript);
fs.writeFileSync(path.join(standaloneDir, 'package.json'), JSON.stringify({ name: "peptech-server", private: true, main: "server.js" }, null, 2));

console.log('[PEPTECH] Prepared lightweight Hostinger dist and .next/standalone entrypoints.');
console.log('[PEPTECH] Production build completed successfully!');
