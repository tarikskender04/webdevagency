import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { existsSync, readFileSync, statSync } from 'node:fs';

const updates = JSON.parse(readFileSync('public/lupo/updates.json', 'utf8'));
const hasDmg = existsSync('public/lupo/Lupo.dmg');

async function noOverflow(page: Page): Promise<void> {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
}

test('the Lupo page shows the approved sections, the version from updates.json and the right download state', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/lupo/');
  await expect(page).toHaveTitle('Lupo: Show AI What You Mean | Prodigy Stdio');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Show AI what you mean.');
  await expect(page.locator('main').getByRole('heading', { level: 2 })).toHaveText([
    'Stop explaining screenshots.', 'I built Lupo for myself first.', 'It all stays on your Mac.', 'Opening Lupo the first time', 'What Lupo asks for, and why', 'Try it on your next bug.', 'What’s new',
  ]);
  await expect(page.locator('.lupo-hero .lupo-requirements')).toHaveText(`Free · macOS 26 Tahoe · Apple Silicon · Version ${updates.version}`);
  // Until the release script writes Lupo.dmg, there is nothing to download: the button says Coming soon and isn't a link.
  const downloads = page.getByRole('link', { name: 'Download for Mac' });
  if (hasDmg) await expect(downloads).toHaveCount(2);
  else { await expect(downloads).toHaveCount(0); await expect(page.locator('.lupo-button-soon')).toHaveText(['Coming soon', 'Coming soon']); }
  await expect(page.locator('kbd')).toHaveText(['⌥⇧Space', '⌥⇧S']);

  const releases = page.locator('.lupo-release');
  await expect(releases).toHaveCount(updates.releases.length);
  await expect(releases.first()).toHaveAttribute('open', '');
  await expect(releases.first().locator('summary')).toContainText(`Version ${updates.releases[0].version}`);
  await expect(releases.first().locator('li')).toHaveText(updates.releases[0].notes);

  await page.getByRole('link', { name: /First time\? Here’s how to open it/ }).click();
  await expect(page).toHaveURL(/#first-launch$/);
  await expect(page.locator('.lupo-install-steps h3')).toHaveText(['Drag Lupo into Applications.', 'Open Lupo.', 'Click Open Anyway.', 'Confirm it.']);
});

for (const width of [320, 390, 1440]) {
  test(`the Lupo page fits and passes axe at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/lupo/');
    await page.waitForLoadState('networkidle');
    await noOverflow(page);
    const broken = await page.locator('img').evaluateAll(images => images.filter((image): image is HTMLImageElement => image instanceof HTMLImageElement).filter(image => image.complete && image.naturalWidth === 0).map(image => image.src));
    expect(broken).toEqual([]);
    const accessibility = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(accessibility.violations.map(violation => ({ id: violation.id, nodes: violation.nodes.map(node => node.target) }))).toEqual([]);
  });
}

test('the demo video is served and the play badge hands over to the native controls', async ({ page, request }) => {
  const video = await request.head('/lupo/media/lupo-demo.mp4');
  expect(video.ok()).toBe(true);
  expect(video.headers()['content-type']).toContain('video/mp4');
  // Workers static assets are capped at 25 MiB per file.
  expect(statSync('public/lupo/media/lupo-demo.mp4').size).toBeLessThan(25 * 1024 * 1024);
  expect((await request.head('/lupo/media/lupo-demo-poster.jpg')).ok()).toBe(true);

  await page.goto('/lupo/');
  const player = page.locator('[data-lupo-demo] video');
  await expect(player).toHaveJSProperty('controls', false);
  await page.getByRole('button', { name: /Play the Lupo demo video/ }).click();
  await expect(page.locator('.lupo-play')).toBeHidden();
  await expect(player).toHaveJSProperty('controls', true);
  await expect(page.locator('[data-lupo-demo] figcaption')).toHaveText('One session, start to finish.');
});

test('the hero portal puts the demo on the Mac, and reduced motion keeps it in its section with the loop still', async ({ page, request }) => {
  expect((await request.head('/lupo/media/lupo-backdrop.mp4')).ok()).toBe(true);
  expect((await request.head('/lupo/media/lupo-backdrop-poster.jpg')).ok()).toBe(true);
  await page.goto('/lupo/');
  await expect(page.locator('[data-lupo-portal]')).toHaveCount(1);
  await expect(page.locator('.lupo-mac-screen [data-lupo-demo]')).toHaveCount(1);
  await expect(page.locator('#demo')).toBeHidden();

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('[data-lupo-portal]')).toHaveCount(0);
  await expect(page.locator('#demo [data-lupo-demo]')).toBeVisible();
  await expect(page.locator('.lupo-mac')).toBeHidden();
  await expect(page.locator('[data-lupo-backdrop]')).toHaveJSProperty('paused', true);
});

test('the Download button counts and redirects to the stable DMG path', async ({ request }) => {
  const response = await request.get('/lupo/download/', { maxRedirects: 0 });
  expect(response.status()).toBe(302);
  expect(new URL(response.headers().location).pathname).toBe('/lupo/Lupo.dmg');
  expect(response.headers()['cache-control']).toBe('no-store');
});

test('the hero download count comes from stats.json, and the line is empty when there is no count', async ({ page, request }) => {
  const response = await request.get('/lupo/stats.json');
  await page.goto('/lupo/');
  const count = page.locator('[data-lupo-count]');
  // Without a DMG there is no Download button, so no count beside it.
  if (!hasDmg) return expect(count).toHaveCount(0);
  // CI's preview has no database tables, so the endpoint answers 503 there; locally it reads the preview database.
  if (response.ok()) {
    const { downloads } = await response.json();
    expect(typeof downloads).toBe('number');
    if (downloads >= 1) await expect(count).toHaveText(`${downloads.toLocaleString('en')} ${downloads === 1 ? 'download' : 'downloads'} and counting`);
  } else {
    expect(response.status()).toBe(503);
    await expect(count).toHaveText('');
  }
});

test('feedback accepts only well-formed messages from the app', async ({ request, baseURL }) => {
  const endpoint = '/lupo/feedback/';
  const valid = { id: '0b9f6c1e-5a43-4c0e-9d52-3f1f6f1f0a11', rating: 5, message: 'Arrows are great.', email: '', quotable: false, version: '0.1.4', system: '27.2.0' };
  const post = (data: unknown, headers: Record<string, string> = {}) => request.post(endpoint, { data, headers });
  expect((await request.get(endpoint)).status()).toBe(405);
  expect((await post(valid, { origin: 'https://elsewhere.example' })).status()).toBe(403);
  expect((await request.post(endpoint, { data: 'rating=5', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: baseURL! } })).status()).toBe(415);
  expect((await post({ ...valid, message: 'x'.repeat(30_000) })).status()).toBe(413);
  for (const broken of [
    { rating: 6 }, { rating: 4.5 }, { rating: '5' }, { rating: null, message: '  ' }, { message: 'x'.repeat(4001) },
    { email: 'not-an-email' }, { quotable: 'yes' }, { id: 'one' }, { version: '0.1.4\nBcc: someone' }, { system: undefined },
  ]) expect((await post({ ...valid, ...broken })).status(), JSON.stringify(broken)).toBe(400);
  // Without RESEND_API_KEY it says so instead of pretending to deliver.
  for (const complete of [valid, { ...valid, rating: null }, { ...valid, message: '' }]) {
    const unconfigured = await post(complete);
    expect(unconfigured.status()).toBe(503);
    expect(unconfigured.headers()['cache-control']).toBe('no-store');
  }
});

test('updates.json is served as JSON with the fields installed apps read', async ({ request }) => {
  const response = await request.get('/lupo/updates.json');
  expect(response.ok()).toBe(true);
  expect(response.headers()['content-type']).toContain('application/json');
  const served = await response.json();
  for (const field of ['version', 'build', 'date', 'minimumSystem', 'url', 'sha256', 'notes', 'releases']) expect(served).toHaveProperty(field);
  expect(served.releases[0].version).toBe(served.version);
});

test('the header marks Lupo as current and uses the Menu until four nav items fit', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/lupo/');
  await page.setViewportSize({ width: 800, height: 700 });
  const button = page.getByRole('button', { name: 'Menu' });
  await expect(button).toBeVisible();
  await expect(page.locator('.site-header > nav')).toBeHidden();
  await button.click();
  await expect(page.locator('#site-menu').getByRole('link', { name: 'Lupo' })).toHaveAttribute('aria-current', 'page');
  await page.keyboard.press('Escape');
  await expect(page.locator('#site-menu')).toBeHidden();

  await page.setViewportSize({ width: 900, height: 700 });
  await expect(button).toBeHidden();
  await expect(page.locator('.site-header > nav').getByRole('link', { name: 'Lupo' })).toHaveAttribute('aria-current', 'page');
  expect(await page.locator('.site-header').evaluate(header => header.scrollWidth - header.clientWidth)).toBeLessThanOrEqual(0);
  await expect(page.locator('.site-header > nav a.nav-work')).toHaveCSS('height', '40px');
});
