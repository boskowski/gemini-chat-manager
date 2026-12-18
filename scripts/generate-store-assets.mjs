import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { deflateSync, inflateSync } from 'node:zlib';

const CHROMIUM_CANDIDATES = [
  process.env.CHROME_BIN,
  '/usr/bin/chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/microsoft-edge',
].filter(Boolean);

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/**
 * Converts an 8-bit RGB or RGBA PNG into a strict 24-bit RGB PNG (colorType 2, no alpha)
 * as required by Chrome Web Store screenshots and promo tiles.
 */
function toOpaqueRgb24Png(pngBuffer) {
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatParts = [];

  while (offset < pngBuffer.length) {
    const length = pngBuffer.readUInt32BE(offset);
    const type = pngBuffer.toString('ascii', offset + 4, offset + 8);
    const data = pngBuffer.subarray(offset + 8, offset + 8 + length);
    offset += 12 + length;

    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === 'IDAT') {
      idatParts.push(data);
    } else if (type === 'IEND') {
      break;
    }
  }

  if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) {
    throw new Error(`Unsupported PNG format: bitDepth=${bitDepth}, colorType=${colorType}`);
  }
  if (colorType === 2) {
    return pngBuffer;
  }

  const bpp = 4;
  const stride = width * bpp;
  const inflated = inflateSync(Buffer.concat(idatParts));
  const recon = Buffer.alloc(height * stride);

  for (let y = 0; y < height; y++) {
    const filter = inflated[y * (stride + 1)];
    const rowIn = y * (stride + 1) + 1;
    const rowOut = y * stride;

    for (let x = 0; x < stride; x++) {
      const rawByte = inflated[rowIn + x];
      const a = x >= bpp ? recon[rowOut + x - bpp] : 0;
      const b = y > 0 ? recon[rowOut - stride + x] : 0;
      const c = x >= bpp && y > 0 ? recon[rowOut - stride + x - bpp] : 0;
      let val = rawByte;
      if (filter === 1) val = (rawByte + a) & 0xff;
      else if (filter === 2) val = (rawByte + b) & 0xff;
      else if (filter === 3) val = (rawByte + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) val = (rawByte + paethPredictor(a, b, c)) & 0xff;
      recon[rowOut + x] = val;
    }
  }

  const rgbStride = width * 3;
  const outRaw = Buffer.alloc((rgbStride + 1) * height);
  for (let y = 0; y < height; y++) {
    outRaw[y * (rgbStride + 1)] = 0;
    for (let x = 0; x < width; x++) {
      const srcIdx = y * stride + x * 4;
      const dstIdx = y * (rgbStride + 1) + 1 + x * 3;
      const alpha = recon[srcIdx + 3] / 255;
      outRaw[dstIdx] = Math.round(recon[srcIdx] * alpha + 255 * (1 - alpha));
      outRaw[dstIdx + 1] = Math.round(recon[srcIdx + 1] * alpha + 255 * (1 - alpha));
      outRaw[dstIdx + 2] = Math.round(recon[srcIdx + 2] * alpha + 255 * (1 - alpha));
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2; // RGB (no alpha)
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', deflateSync(outRaw, { level: 9 })),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function wait(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function startVitePreview(port) {
  const proc = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    cwd: process.cwd(),
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const url = `http://127.0.0.1:${port}/manager.html?demo=1`;
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(url);
      if (res.ok) return { proc, url };
    } catch {
      // Wait for server startup
    }
    await wait(150);
  }
  proc.kill('SIGTERM');
  throw new Error('Timed out waiting for vite preview server');
}

async function launchChromium(userDataDir) {
  const bin = CHROMIUM_CANDIDATES[0];
  if (!bin) throw new Error('No Chromium binary found');

  const proc = spawn(
    bin,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      '--window-size=1280,800',
      'about:blank',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );

  let stderr = '';
  const wsUrl = await new Promise((resolveUrl, reject) => {
    const timer = setTimeout(() => reject(new Error(`Chromium startup timeout:\n${stderr}`)), 15000);
    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
      const match = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) {
        clearTimeout(timer);
        resolveUrl(match[1]);
      }
    });
    proc.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Chromium exited early (${code}):\n${stderr}`));
    });
  });

  return { proc, wsUrl };
}

class CdpClient {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve: res, reject: rej } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message || JSON.stringify(msg.error)));
        else res(msg.result);
      }
    });
  }

  static async connect(url) {
    const ws = new WebSocket(url);
    await new Promise((res, rej) => {
      ws.addEventListener('open', res, { once: true });
      ws.addEventListener('error', rej, { once: true });
    });
    return new CdpClient(ws);
  }

  send(method, params = {}, sessionId) {
    const id = this.nextId++;
    return new Promise((resolveReq, rejectReq) => {
      this.pending.set(id, { resolve: resolveReq, reject: rejectReq });
      const payload = sessionId ? { id, method, params, sessionId } : { id, method, params };
      this.ws.send(JSON.stringify(payload));
    });
  }

  close() {
    this.ws.close();
  }
}

async function capturePage(cdp, sessionId, width, height, outPath) {
  await cdp.send(
    'Emulation.setDeviceMetricsOverride',
    { width, height, deviceScaleFactor: 1, mobile: false },
    sessionId,
  );
  await wait(250);
  const { data } = await cdp.send(
    'Page.captureScreenshot',
    { format: 'png', fromSurface: true },
    sessionId,
  );
  const rgbPng = toOpaqueRgb24Png(Buffer.from(data, 'base64'));
  writeFileSync(outPath, rgbPng);
  console.log(`Captured ${outPath} (${width}x${height}, ${rgbPng.length} bytes, RGB24)`);
}

function buildPromoHtml(iconBase64) {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: 440px;
    height: 280px;
    overflow: hidden;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    background: linear-gradient(135deg, #0f172a 0%, #134e4a 58%, #0f766e 100%);
    color: #f8fafc;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    padding: 28px 30px;
    position: relative;
  }
  .glow {
    position: absolute;
    width: 240px;
    height: 240px;
    border-radius: 999px;
    background: radial-gradient(circle, rgba(94, 234, 212, 0.24) 0%, rgba(94, 234, 212, 0) 72%);
    top: -70px;
    right: -60px;
    pointer-events: none;
  }
  .top {
    display: flex;
    align-items: center;
    gap: 16px;
    z-index: 1;
  }
  .icon {
    width: 68px;
    height: 68px;
    border-radius: 16px;
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.35);
    flex-shrink: 0;
  }
  h1 {
    font-size: 24px;
    line-height: 1.15;
    font-weight: 750;
    letter-spacing: -0.02em;
    color: #ffffff;
  }
  .sub {
    margin-top: 6px;
    font-size: 13px;
    color: #99f6e4;
    font-weight: 600;
  }
  .desc {
    font-size: 15px;
    line-height: 1.45;
    color: #e2e8f0;
    z-index: 1;
  }
  .pills {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    z-index: 1;
  }
  .pill {
    font-size: 12px;
    font-weight: 600;
    padding: 5px 10px;
    border-radius: 999px;
    background: rgba(15, 23, 42, 0.52);
    border: 1px solid rgba(94, 234, 212, 0.35);
    color: #ccfbf1;
  }
</style>
</head>
<body>
  <div class="glow"></div>
  <div class="top">
    <img class="icon" src="data:image/png;base64,${iconBase64}" alt="" />
    <div>
      <h1>Chat Manager<br/>for Gemini</h1>
      <div class="sub">Unofficial Extension · Local-Only</div>
    </div>
  </div>
  <p class="desc">Full-text search, smart filters, split preview, Markdown/JSON/HTML export, and safe bulk delete.</p>
  <div class="pills">
    <span class="pill">Full-Text Search</span>
    <span class="pill">Export &amp; Copy</span>
    <span class="pill">Safe Bulk Delete</span>
  </div>
</body>
</html>`;
}

async function main() {
  const storeDir = resolve(process.cwd(), 'store-assets');
  mkdirSync(storeDir, { recursive: true });
  const tempProfile = mkdtempSync(join(tmpdir(), 'cmg-screenshots-'));
  const port = 4179;

  let viteProc;
  let browserProc;
  let cdp;

  try {
    const server = await startVitePreview(port);
    viteProc = server.proc;

    const browser = await launchChromium(tempProfile);
    browserProc = browser.proc;
    cdp = await CdpClient.connect(browser.wsUrl);

    const { targetId } = await cdp.send('Target.createTarget', { url: server.url });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    await cdp.send('Page.enable', {}, sessionId);
    await cdp.send('Runtime.enable', {}, sessionId);

    const evalJs = async (expression) => {
      const res = await cdp.send(
        'Runtime.evaluate',
        { expression, awaitPromise: true, returnByValue: true },
        sessionId,
      );
      if (res.exceptionDetails) {
        throw new Error(res.exceptionDetails.text || 'JS evaluation failed');
      }
      return res.result?.value;
    };

    // Wait for demo chats to render
    await wait(900);

    // Screenshot 1: Light mode split-pane preview + 2 selected chats showing BulkActionBar
    await evalJs(`(() => {
      localStorage.setItem('gcm:theme', 'light');
      document.documentElement.dataset.theme = 'light';
      document.documentElement.style.colorScheme = 'light';
      const rows = document.querySelectorAll('.chat-row');
      if (rows[0]) rows[0].click();
      const checkboxes = document.querySelectorAll('.chat-row input[type="checkbox"]');
      if (checkboxes[0]) checkboxes[0].click();
      if (checkboxes[2]) checkboxes[2].click();
    })()`);
    await wait(450);
    await capturePage(cdp, sessionId, 1280, 800, resolve(storeDir, 'screenshot-1-split-view.png'));

    // Screenshot 2: Light mode search with highlighted snippets + preview match jumper
    await evalJs(`(() => {
      const checkboxes = document.querySelectorAll('.chat-row input[type="checkbox"]:checked');
      checkboxes.forEach((cb) => cb.click());
      const input = document.querySelector('.search-input');
      if (input) {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(input, 'IndexedDB');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
    })()`);
    await wait(450);
    await evalJs(`(() => {
      const firstRow = document.querySelector('.chat-row');
      if (firstRow) firstRow.click();
    })()`);
    await wait(450);
    await capturePage(
      cdp,
      sessionId,
      1280,
      800,
      resolve(storeDir, 'screenshot-2-search-highlight.png'),
    );

    // Screenshot 3: Dark theme with multiple chats selected and Export dialog open
    await evalJs(`(() => {
      const clearBtn = document.querySelector('button[aria-label="Clear search"]');
      if (clearBtn) clearBtn.click();
      localStorage.setItem('gcm:theme', 'dark');
      document.documentElement.dataset.theme = 'dark';
      document.documentElement.style.colorScheme = 'dark';
    })()`);
    await wait(300);
    await evalJs(`(() => {
      const checkboxes = document.querySelectorAll('.chat-row input[type="checkbox"]');
      if (checkboxes[0]) checkboxes[0].click();
      if (checkboxes[1]) checkboxes[1].click();
      if (checkboxes[3]) checkboxes[3].click();
    })()`);
    await wait(250);
    await evalJs(`(() => {
      const exportBtn = Array.from(document.querySelectorAll('.bulk-bar button'))
        .find((b) => b.textContent && b.textContent.includes('Export'));
      if (exportBtn) exportBtn.click();
    })()`);
    await wait(450);
    await capturePage(cdp, sessionId, 1280, 800, resolve(storeDir, 'screenshot-3-dark-export.png'));

    // Promo tile: 440x280 RGB24
    const iconB64 = readFileSync(resolve(process.cwd(), 'public/icons/icon-128.png')).toString('base64');
    const promoHtml = buildPromoHtml(iconB64);
    await cdp.send(
      'Page.navigate',
      { url: `data:text/html;charset=utf-8,${encodeURIComponent(promoHtml)}` },
      sessionId,
    );
    await wait(400);
    await capturePage(cdp, sessionId, 440, 280, resolve(storeDir, 'promo-440x280.png'));
  } finally {
    cdp?.close();
    browserProc?.kill('SIGTERM');
    viteProc?.kill('SIGTERM');
    rmSync(tempProfile, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
