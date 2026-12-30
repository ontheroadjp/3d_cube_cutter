import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { checkDisplaySettings } from './display-settings.mjs';
import { checkLearningMode } from './learning-mode.mjs';
import { checkNetFoldTransition } from './net-fold-transition.mjs';
import { checkPresetCamera } from './preset-camera.mjs';
import { checkSelection }from './touch-selection.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '../../dist');
const STARTUP_TIMEOUT_MS = 15_000;

const MIME_TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].filter(Boolean);

function findChromeExecutable() {
  for (const candidate of CHROME_CANDIDATES) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

function createDistServer(distDir) {
  return http.createServer((req, res) => {
    const requestUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
    const decodedPath = decodeURIComponent(requestUrl.pathname);
    const relativePath = decodedPath === '/' ? 'index.html' : decodedPath.replace(/^\/+/, '');
    const filePath = path.resolve(distDir, relativePath);

    if (filePath !== distDir && !filePath.startsWith(`${distDir}${path.sep}`)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }

    fs.readFile(filePath, (err, data) => {
      if (err) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream' });
      res.end(data);
    });
  });
}

async function runStartupCheck() {
  if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
    throw new Error(`Build output not found at ${DIST_DIR}. Run "npm run build" first.`);
  }

  const server = createDistServer(DIST_DIR);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Failed to bind local HTTP server.');
  }
  const baseUrl = `http://127.0.0.1:${address.port}`;
  const localOrigin = new URL(baseUrl).origin;

  const executablePath = findChromeExecutable();
  const launchOptions = {
    headless: true,
    // Enable software WebGL so Three.js WebGLRenderer initializes on headless CI runners without a GPU.
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
    ],
    ...(executablePath ? { executablePath } : { channel: 'chrome' }),
  };

  let browser;
  try {
    browser = await chromium.launch(launchOptions);
    const context = await browser.newContext();
    const page = await context.newPage();

    const pageErrors = [];
    const blockedExternalScripts = [];
    const failedLocalRequests = [];

    page.on('pageerror', (err) => {
      pageErrors.push(err instanceof Error ? err.stack ?? err.message : String(err));
    });

    page.on('requestfailed', (req) => {
      const reqUrl = req.url();
      if (reqUrl.startsWith(localOrigin)) {
        failedLocalRequests.push(`${reqUrl}: ${req.failure()?.errorText ?? 'unknown'}`);
      }
    });

    // Block all external JavaScript requests to verify the built bundle runs without JS CDNs (#214).
    await page.route('**/*', (route) => {
      const request = route.request();
      const parsed = new URL(request.url());
      const isLocal = parsed.origin === localOrigin || parsed.protocol === 'data:' || parsed.protocol === 'blob:';
      const isScript = request.resourceType() === 'script' || /\.m?js$/i.test(parsed.pathname);

      if (!isLocal && isScript) {
        blockedExternalScripts.push(request.url());
        return route.abort('blockedbyclient');
      }
      return route.continue();
    });

    await page.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: STARTUP_TIMEOUT_MS });
    await page.waitForSelector('canvas', { state: 'visible', timeout: STARTUP_TIMEOUT_MS });
    await page.waitForSelector('#react-side-panel-root .chatgpt-sidebar', {
      state: 'visible',
      timeout: STARTUP_TIMEOUT_MS,
    });

    const canvasBox = await page.locator('canvas').first().boundingBox();
    if (!canvasBox || canvasBox.width <= 0 || canvasBox.height <= 0) {
      throw new Error(`Canvas did not render with non-zero size: ${JSON.stringify(canvasBox)}`);
    }

    if (blockedExternalScripts.length > 0) {
      throw new Error(`Blocked external JS requests during startup:\n${blockedExternalScripts.join('\n')}`);
    }
    if (failedLocalRequests.length > 0) {
      throw new Error(`Failed local asset requests during startup:\n${failedLocalRequests.join('\n')}`);
    }
    if (pageErrors.length > 0) {
      throw new Error(`Uncaught page errors during startup:\n${pageErrors.join('\n')}`);
    }

    console.log(
      `Browser startup check passed (${Math.round(canvasBox.width)}x${Math.round(canvasBox.height)} canvas, React panel visible, 0 external JS requests, 0 uncaught errors).`
    );
    await checkSelection(browser, baseUrl);
    await checkNetFoldTransition(browser, baseUrl);
    await checkPresetCamera(browser, baseUrl);
    await checkLearningMode(browser, baseUrl);
    await checkDisplaySettings(browser, baseUrl);
  } finally {
    if (browser) {
      await browser.close();
    }
    await new Promise((resolve) => server.close(resolve));
  }
}

runStartupCheck().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
