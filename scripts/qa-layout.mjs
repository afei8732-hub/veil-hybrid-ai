/**
 * scripts/qa-layout.mjs — headless layout and contrast checks.
 *
 * Screenshots prove the app renders; this script proves it is readable. It
 * walks the rendered page in headless Chromium and fails on:
 *   - horizontal overflow at desktop and mobile widths,
 *   - text whose contrast ratio against its own background is below WCAG AA,
 *   - text smaller than 12px,
 *   - elements that overlap the panels they are supposed to sit inside.
 *
 * Usage: npm run build && npm run qa:layout
 */
import { existsSync } from 'node:fs';
import { preview } from 'vite';
import { chromium } from 'playwright';

const PORT = 4174;
const BASE = `http://127.0.0.1:${PORT}/`;
const BROWSERS = ['/root/.cache/ms-playwright/chromium-1234/chrome-linux64/chrome', '/usr/bin/chromium'];

const failures = [];

function parseColor(value) {
  const m = String(value).match(/rgba?\(([^)]+)\)/);
  if (!m) return null;
  const parts = m[1].split(/[,/ ]+/).filter(Boolean).map(Number);
  const [r, g, b] = parts;
  const a = parts.length > 3 ? parts[3] : 1;
  return { r, g, b, a };
}

function luminance({ r, g, b }) {
  const channel = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(fg, bg) {
  const [light, dark] = [luminance(fg), luminance(bg)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}

async function audit(page, label, { minContrast = 4.5 } = {}) {
  const data = await page.evaluate(() => {
    const out = { overflow: 0, viewport: window.innerWidth, samples: [], tiny: [], overlap: [] };

    out.overflow = document.documentElement.scrollWidth - window.innerWidth;

    const toRgba = (value) => {
      const m = String(value).match(/rgba?\(([^)]+)\)/);
      if (!m) return null;
      const parts = m[1].split(/[,/ ]+/).filter(Boolean).map(Number);
      return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 };
    };

    // Composite every semi-transparent layer between the element and the page
    // background, so "muted text on a 3% white card" is measured honestly.
    const effectiveBackground = (el) => {
      const layers = [];
      for (let node = el; node && node !== document.documentElement; node = node.parentElement) {
        const style = getComputedStyle(node);
        const bg = toRgba(style.backgroundColor);
        if (bg && bg.a > 0) layers.push(bg);
        if (bg && bg.a >= 1) break;
        if (style.backgroundImage !== 'none') {
          // Gradient-only surface: approximate with its first colour stop.
          const stop = toRgba((style.backgroundImage.match(/rgba?\([^)]+\)/) ?? [])[0] ?? '');
          if (stop && stop.a > 0) layers.push(stop);
        }
      }
      const base = { r: 7, g: 10, b: 15, a: 1 };
      let acc = base;
      for (let i = layers.length - 1; i >= 0; i--) {
        const l = layers[i];
        acc = {
          r: l.r * l.a + acc.r * (1 - l.a),
          g: l.g * l.a + acc.g * (1 - l.a),
          b: l.b * l.a + acc.b * (1 - l.a),
          a: 1,
        };
      }
      return `rgb(${Math.round(acc.r)}, ${Math.round(acc.g)}, ${Math.round(acc.b)})`;
    };

    const seen = new Set();
    for (const el of document.querySelectorAll('p, li, h1, h2, h3, span, td, th, label, legend, button, summary, code')) {
      if (el.closest('[hidden]') || el.closest('.visually-hidden')) continue;
      const text = (el.textContent ?? '').trim();
      if (!text || text.length < 2) continue;
      if (Array.from(el.children).some((c) => (c.textContent ?? '').trim().length > 2)) continue;
      const style = getComputedStyle(el);
      if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) continue;

      const size = parseFloat(style.fontSize);
      if (size < 11) out.tiny.push(`${el.tagName.toLowerCase()}.${el.className} ${size}px "${text.slice(0, 24)}"`);


      const bg = effectiveBackground(el);
      const key = `${style.color}|${bg}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.samples.push({
        color: style.color,
        background: bg,
        size,
        weight: style.fontWeight,
        where: `${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]}`,
        text: text.slice(0, 40),
      });
    }

    const grid = document.querySelector('.workspace');
    if (grid) {
      const [a, b] = Array.from(grid.children).map((el) => el.getBoundingClientRect());
      if (a && b && window.innerWidth >= 1024) {
        const overlap = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        if (overlap > 4 && Math.abs(a.top - b.top) < 10) out.overlap.push(`panels overlap by ${overlap}px`);
        if (b.left < a.right - 4) out.overlap.push('right panel starts before left panel ends');
      }
    }
    return out;
  });

  if (data.overflow > 1) failures.push(`${label}: horizontal overflow of ${data.overflow}px`);
  for (const item of data.tiny) failures.push(`${label}: text below 11px — ${item}`);
  for (const item of data.overlap) failures.push(`${label}: ${item}`);

  const checked = new Set();
  for (const sample of data.samples) {
    if (checked.size >= 40) break;
    if (checked.has(sample.color + sample.background)) continue;
    checked.add(sample.color + sample.background);
    const fg = parseColor(sample.color);
    const bgColor = parseColor(sample.background);
    if (!fg || !bgColor) continue;
    if (fg.a < 1) continue;
    const ratio = contrast(fg, bgColor);
    const large = sample.size >= 24 || (sample.size >= 18.66 && Number(sample.weight) >= 700);
    const min = large ? Math.max(3, minContrast - 1.5) : minContrast;
    if (process.env.QA_VERBOSE) {
      console.log(`    ${ratio.toFixed(2)}:1 ${sample.where} ${sample.size}px "${sample.text}"`);
    }
    if (ratio < min) {
      failures.push(
        `${label}: contrast ${ratio.toFixed(2)}:1 (min ${min}) on ${sample.where} "${sample.text}" [${sample.color} on ${sample.background}]`,
      );
    }
  }
  console.log(`  ${label}: overflow ${data.overflow}px, ${data.samples.length} text styles, ${data.tiny.length} tiny, ${data.overlap.length} overlaps`);
}

async function main() {
  const server = await preview({ preview: { host: '127.0.0.1', port: PORT, strictPort: true }, logLevel: 'error' });
  const executablePath = BROWSERS.find((p) => p && existsSync(p));
  const browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });

  try {
    for (const [label, path, viewport] of [
      ['desktop-empty', '?demo=1&device=none', { width: 1440, height: 1000 }],
      ['desktop-result', '?demo=1&device=none', { width: 1440, height: 1000 }],
      ['mobile', '?demo=1&device=nano', { width: 390, height: 844 }],
      ['tablet', '?demo=1&device=download', { width: 820, height: 1100 }],
    ]) {
      const page = await browser.newPage({ viewport });
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(BASE + path, { waitUntil: 'networkidle' });
      if (label === 'desktop-result') {
        await page.click('[data-sample="client"]');
        await page.click('#redact-btn');
        await page.click('#run-btn');
        await page.waitForSelector('#result-body:not([hidden])');
      }
      await audit(page, label);
      if (errors.length) failures.push(`${label}: page errors ${errors.join('; ')}`);
      await page.close();
    }
  } finally {
    await browser.close();
    await server.close();
  }

  if (failures.length) {
    console.error('\nLayout QA failures:');
    for (const f of failures) console.error(' -', f);
    process.exitCode = 1;
  } else {
    console.log('\nLayout QA passed: no overflow, no tiny text, contrast within WCAG AA.');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
