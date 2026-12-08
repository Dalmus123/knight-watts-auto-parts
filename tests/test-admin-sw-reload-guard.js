/**
 * Headless check: admin must not enter a reload / navigation loop.
 * - Confirms EXPECTED_SW_CACHE matches service-worker CACHE_NAME
 * - Serves the site, opens /admin/, counts navigations for 60s
 * - Simulates cache-name mismatch / FORCE_RELOAD / controllerchange and asserts ≤1 reload
 */
const path = require('path');
const http = require('http');
const fs = require('fs');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8765;
const BASE = `http://127.0.0.1:${PORT}`;
const WATCH_MS = 60000;

function readExpectedVersions() {
  const sw = fs.readFileSync(path.join(ROOT, 'service-worker.js'), 'utf8');
  const admin = fs.readFileSync(path.join(ROOT, 'admin/admin.js'), 'utf8');
  const swMatch = sw.match(/const CACHE_NAME\s*=\s*['"]([^'"]+)['"]/);
  const expectedMatch = admin.match(/const EXPECTED_SW_CACHE\s*=\s*['"]([^'"]+)['"]/);
  return {
    cacheName: swMatch && swMatch[1],
    expected: expectedMatch && expectedMatch[1]
  };
}

function contentType(filePath) {
  if (filePath.endsWith('.html')) return 'text/html; charset=utf-8';
  if (filePath.endsWith('.js')) return 'application/javascript; charset=utf-8';
  if (filePath.endsWith('.css')) return 'text/css; charset=utf-8';
  if (filePath.endsWith('.json')) return 'application/json';
  if (filePath.endsWith('.png')) return 'image/png';
  if (filePath.endsWith('.svg')) return 'image/svg+xml';
  return 'application/octet-stream';
}

function startStaticServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      if (urlPath === '/') urlPath = '/index.html';
      if (urlPath === '/admin' || urlPath === '/admin/') urlPath = '/admin/index.html';
      const filePath = path.join(ROOT, urlPath.replace(/^\//, ''));
      if (!filePath.startsWith(ROOT) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        res.writeHead(404);
        res.end('not found');
        return;
      }
      res.writeHead(200, {
        'Content-Type': contentType(filePath),
        'Cache-Control': 'no-store'
      });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(PORT, '127.0.0.1', () => resolve(server));
  });
}

async function ensurePlaywright() {
  try {
    return require('playwright');
  } catch (_) {
    console.log('Installing playwright…');
    await new Promise((resolve, reject) => {
      const child = spawn('npm', ['install', '--no-save', 'playwright@1.40.0'], {
        cwd: ROOT,
        stdio: 'inherit'
      });
      child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error('npm install failed'))));
    });
    return require('playwright');
  }
}

async function main() {
  const versions = readExpectedVersions();
  console.log('CACHE_NAME:', versions.cacheName);
  console.log('EXPECTED_SW_CACHE:', versions.expected);
  if (!versions.cacheName || !versions.expected || versions.cacheName !== versions.expected) {
    console.error('FAIL: EXPECTED_SW_CACHE must equal service-worker CACHE_NAME');
    process.exit(1);
  }
  console.log('✓ Version constants are in sync');

  const playwright = await ensurePlaywright();
  const server = await startStaticServer();
  const browser = await playwright.chromium.launch({ headless: true });
  const context = await browser.newContext();

  // Instrument forceAppReload's navigation so tests can count reloads without leaving the page
  await context.route('**/admin/admin.js*', async (route) => {
    const response = await route.fetch();
    let body = await response.text();
    body = body.replace(
      'window.location.replace(url.toString());',
      'window.__kwReloadLog = window.__kwReloadLog || []; window.__kwReloadLog.push(url.toString()); return;'
    );
    await route.fulfill({
      status: response.status(),
      headers: response.headers(),
      body
    });
  });

  await context.addInitScript(() => {
    window.__kwReloadLog = [];
  });

  const page = await context.newPage();
  const navigations = [];
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) {
      navigations.push({ at: Date.now(), url: frame.url() });
      console.log('nav', navigations.length, frame.url());
    }
  });

  await page.goto(`${BASE}/admin/#/my-sales`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.__kwAdminSwTest && typeof forceAppReload === 'function', null, {
    timeout: 15000
  });
  // Allow SW install/activate messages (if any) to settle
  await page.waitForTimeout(2000);

  const earlySwReloads = await page.evaluate(() => (window.__kwReloadLog || []).slice());
  console.log('SW-driven replace calls on boot:', earlySwReloads.length, earlySwReloads);
  if (earlySwReloads.length > 1) {
    console.error('FAIL: SW boot already looped replace more than once');
    await browser.close();
    server.close();
    process.exit(1);
  }

  const mismatchResult = await page.evaluate((expected) => {
    if (!window.__kwAdminSwTest) {
      return { error: '__kwAdminSwTest missing' };
    }

    window.__kwAdminSwTest.resetGuard();
    window.__kwReloadLog = [];

    forceAppReload('cache-name-mismatch', expected);
    forceAppReload('cache-name-mismatch', expected);
    forceAppReload('FORCE_RELOAD', expected);
    forceAppReload('controllerchange', expected);

    return {
      replaceCount: window.__kwReloadLog.length,
      urls: window.__kwReloadLog.slice(),
      expected
    };
  }, versions.expected);

  console.log('mismatch simulation:', JSON.stringify(mismatchResult));
  if (mismatchResult.error) {
    console.error('FAIL:', mismatchResult.error);
    await browser.close();
    server.close();
    process.exit(1);
  }
  if (mismatchResult.replaceCount !== 1) {
    console.error('FAIL: expected exactly 1 reload for a SW version, got', mismatchResult.replaceCount);
    await browser.close();
    server.close();
    process.exit(1);
  }
  console.log('✓ Reload guard fires at most once per SW version');

  // Confirm login is not shown while boot is active at first paint path:
  // After scripts run without a session, either boot hides + login shows, or boot still waits on network.
  await page.waitForTimeout(4000);
  const afterAuth = await page.evaluate(() => ({
    loginDisplay: document.getElementById('loginScreen')?.style.display,
    bootDisplay: document.getElementById('authBoot')?.style.display,
    loginInlineHidden: document.getElementById('loginScreen')?.getAttribute('style')?.includes('display: none')
  }));
  console.log('after auth settle:', afterAuth);
  if (afterAuth.loginDisplay === 'flex' && afterAuth.bootDisplay === 'none') {
    console.log('✓ Login shown only after session check; boot dismissed');
  } else {
    console.warn('WARN: auth UI still settling (supabase may be unreachable offline) — login starts hidden in HTML');
  }

  const navBeforeWatch = navigations.length;
  console.log(`Watching for unexpected navigations for ${WATCH_MS / 1000}s (baseline navs=${navBeforeWatch})…`);
  await page.waitForTimeout(WATCH_MS);
  const extraNavs = navigations.slice(navBeforeWatch);
  console.log('extra navigations during watch:', extraNavs.length);
  extraNavs.forEach((n) => console.log(' ', n.url));

  await browser.close();
  server.close();

  if (extraNavs.length > 0) {
    console.error('FAIL: unexpected navigations during 60s watch');
    process.exit(1);
  }

  console.log('✓ No repeated reloads/navigations over 60s');
  console.log('PASS');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
