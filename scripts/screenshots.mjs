/**
 * scripts/screenshots.mjs — capture the app with a real headless Chromium.
 *
 * The captures run against the production build served by `vite preview` on
 * 127.0.0.1 only, in `?demo=1` mode: the UI shows a permanent demo banner and
 * the responses come from the local extractive engine, so nothing here claims
 * to be real Gemini output. Routing, redaction, rehydration and the ledger are
 * the real implementations.
 *
 * Usage: npm run build && npm run screenshots
 */
import { mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { preview } from 'vite';
import { chromium } from 'playwright';

const BASE = 'http://127.0.0.1:4173/';
const OUT = 'screenshots';

const CANDIDATE_BROWSERS = [
  process.env.CHROME_PATH,
  '/root/.cache/ms-playwright/chromium-1234/chrome-linux64/chrome',
  '/usr/bin/chromium',
].filter(Boolean);

function resolveBrowser() {
  for (const candidate of CANDIDATE_BROWSERS) {
    if (candidate && existsSync(candidate)) return candidate;
  }
  return undefined; // let Playwright use its own download
}

const problems = [];

function normalize(text) {
  return (text ?? '').replace(/\s+/g, ' ').trim();
}

async function openPage(browser, url, viewport = { width: 1440, height: 1000 }) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
  page.on('pageerror', (err) => problems.push(`pageerror on ${url}: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') problems.push(`console error on ${url}: ${msg.text()}`);
  });
  await page.goto(url, { waitUntil: 'networkidle' });
  return page;
}

async function layoutCheck(page, label, maxWidth) {
  const result = await page.evaluate(() => {
    const doc = document.documentElement;
    const overflowing = Array.from(document.querySelectorAll('body *'))
      .filter((el) => {
        const style = getComputedStyle(el);
        if (style.position === 'fixed' || style.display === 'none') return false;
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.right > window.innerWidth + 1;
      })
      .slice(0, 5)
      .map((el) => `${el.tagName.toLowerCase()}#${el.id || ''}.${el.className || ''}`);
    return {
      scrollWidth: doc.scrollWidth,
      innerWidth: window.innerWidth,
      overflowing,
      title: document.title,
    };
  });
  if (result.scrollWidth > result.innerWidth + 1) {
    problems.push(`${label}: horizontal overflow ${result.scrollWidth} > ${result.innerWidth} (${result.overflowing.join(', ')})`);
  }
  if (maxWidth && result.innerWidth > maxWidth) {
    problems.push(`${label}: viewport wider than expected`);
  }
  return result;
}

async function runTask(page, { sample, task, previewRedaction = false }) {
  await page.click(`[data-sample="${sample}"]`);
  if (task) await page.check(`input[name="task"][value="${task}"]`);
  if (previewRedaction) await page.click('#redact-btn');
  await page.click('#run-btn');
  await page.waitForSelector('#result-body:not([hidden])', { timeout: 10_000 });
  await page.waitForTimeout(250);
  return {
    badge: normalize(await page.textContent('#result-badge')),
    offDevice: normalize(await page.textContent('#meta-offdevice')),
    latency: normalize(await page.textContent('#meta-latency')),
    output: normalize(await page.textContent('#result-text')).slice(0, 120),
    rows: await page.locator('#ledger-body tr').count(),
  };
}

async function shot(page, name, { fullPage = true } = {}) {
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage });
  console.log(`  saved ${OUT}/${name}.png`);
}

async function main() {
  await mkdir(OUT, { recursive: true });

  const server = await preview({
    preview: { host: '127.0.0.1', port: 4173, strictPort: true },
    logLevel: 'error',
  });

  const executablePath = resolveBrowser();
  const browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });

  try {
    // 1. First contact: empty scratchpad, honest "no on-device model" state.
    {
      const page = await context.newPage();
      await page.goto(`${BASE}?demo=1&device=none`, { waitUntil: 'networkidle' });
      await layoutCheck(page, '01-empty');
      await shot(page, '01-empty');
      console.log('  empty:', normalize(await page.textContent('#gate-note')).slice(0, 70));
      await page.close();
    }

    // 2. Sensitive text, Nano ready -> on-device, 0 characters uploaded.
    {
      const page = await context.newPage();
      await page.goto(`${BASE}?demo=1&device=nano`, { waitUntil: 'networkidle' });
      const result = await runTask(page, { sample: 'clinic', task: 'summarize' });
      await layoutCheck(page, '02-on-device');
      await shot(page, '02-on-device');
      console.log('  on-device:', result);
      await page.close();
    }

    // 3. Sensitive text, no Nano -> redact, cloud, rehydrate locally.
    {
      const page = await context.newPage();
      await page.goto(`${BASE}?demo=1&device=none`, { waitUntil: 'networkidle' });
      const result = await runTask(page, { sample: 'client', task: 'actions', previewRedaction: true });
      await layoutCheck(page, '03-cloud-redacted');
      await shot(page, '03-cloud-redacted');
      console.log('  redacted:', result);
      await page.close();
    }

    // 4. Clean text, no Nano -> plain cloud route.
    {
      const page = await context.newPage();
      await page.goto(`${BASE}?demo=1&device=none`, { waitUntil: 'networkidle' });
      const result = await runTask(page, { sample: 'notes', task: 'actions' });
      await layoutCheck(page, '04-cloud-safe');
      await shot(page, '04-cloud-safe');
      console.log('  cloud:', result);
      await page.close();
    }

    // 5. Offline with no on-device model: the run button refuses to send.
    {
      const page = await context.newPage();
      await page.goto(`${BASE}?demo=1&device=none&offline=1`, { waitUntil: 'networkidle' });
      await page.click('[data-sample="clinic"]');
      await page.waitForTimeout(300);
      const disabled = await page.locator('#run-btn').isDisabled();
      const label = normalize(await page.textContent('#run-btn'));
      await layoutCheck(page, '05-offline-blocked');
      await shot(page, '05-offline-blocked');
      console.log('  offline blocked: disabled =', disabled, '| label =', label);
      await page.close();
    }

    // 6. Offline with Nano ready: fully local.
    {
      const page = await context.newPage();
      await page.goto(`${BASE}?demo=1&device=nano&offline=1`, { waitUntil: 'networkidle' });
      const result = await runTask(page, { sample: 'clinic', task: 'polite' });
      await layoutCheck(page, '06-offline-on-device');
      await shot(page, '06-offline-on-device');
      console.log('  offline on-device:', result);
      await page.close();
    }

    // 7. Ledger with a mix of routes, accumulated in one browser profile.
    {
      const nano = await context.newPage();
      await nano.goto(`${BASE}?demo=1&device=nano`, { waitUntil: 'networkidle' });
      await runTask(nano, { sample: 'clinic', task: 'summarize' });
      await nano.close();

      const cloud = await context.newPage();
      await cloud.goto(`${BASE}?demo=1&device=none`, { waitUntil: 'networkidle' });
      await runTask(cloud, { sample: 'client', task: 'actions' });
      await runTask(cloud, { sample: 'notes', task: 'jargon' });
      await cloud.close();

      const page = await context.newPage();
      await page.goto(`${BASE}?demo=1&device=nano`, { waitUntil: 'networkidle' });
      const result = await runTask(page, { sample: 'notes', task: 'summarize' });
      await page.locator('#ledger-tiles').scrollIntoViewIfNeeded();
      await layoutCheck(page, '07-ledger');
      await shot(page, '07-ledger');
      console.log('  ledger rows:', result.rows, '| share:', normalize(await page.textContent('#tile-share')));
      await page.close();
    }

    // 8. Mobile layout.
    {
      const page = await context.newPage();
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`${BASE}?demo=1&device=nano`, { waitUntil: 'networkidle' });
      const result = await runTask(page, { sample: 'clinic', task: 'summarize' });
      await layoutCheck(page, '08-mobile');
      await shot(page, '08-mobile');
      console.log('  mobile:', result.badge);
      await page.close();
    }

    // 9. Demo-mode badge, honest labelling at the top of the page.
    {
      const page = await context.newPage();
      await page.goto(`${BASE}?demo=1&device=none`, { waitUntil: 'networkidle' });
      await page.click('[data-sample="client"]');
      await page.click('#redact-btn');
      await page.waitForTimeout(300);
      const banner = normalize(await page.textContent('#banner'));
      const callout = normalize(await page.textContent('#callout-note'));
      await page.locator('#callout').screenshot({ path: `${OUT}/09-redaction-preview.png` });
      console.log(`  saved ${OUT}/09-redaction-preview.png`);
      console.log('  banner:', banner.slice(0, 90));
      console.log('  callout:', callout.slice(0, 90));
      await page.close();
    }
  } finally {
    await browser.close();
    await server.close();
  }

  if (problems.length > 0) {
    console.error('\nLayout / console problems:');
    for (const problem of problems) console.error(' -', problem);
    process.exitCode = 1;
  } else {
    console.log('\nNo console errors, no horizontal overflow.');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
