import { test, expect } from './fixtures';
import { HOTELOGIX_URL } from '../support/site';

/**
 * /book is a plain redirect to the Hotelogix booking engine (no wrapper, no iframe). Hotelogix rejected
 * visitors from this subdomain until no Referer was sent, so the redirect must send none. The engine is
 * stubbed here, so these tests check our page and never depend on the live engine loading.
 */
const ENGINE = /^https:\/\/booking\.staygrid\.com\//;
const stubEngine = (page: import('@playwright/test').Page, referers: Array<string | undefined> = []) =>
  page.route(ENGINE, (route) => {
    referers.push(route.request().headers()['referer']);
    return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>engine stub</title>' });
  });

test.describe('Booking page (/book)', () => {
  test('redirects straight to the Hotelogix URL and sends no Referer', async ({ page }) => {
    const referers: Array<string | undefined> = [];
    await stubEngine(page, referers);
    await page.goto('/book');
    await page.waitForURL(HOTELOGIX_URL);
    expect(referers.length).toBeGreaterThan(0);
    expect(referers.every((r) => r === undefined)).toBe(true);
  });

  test('replaces its history entry, so Back does not return to /book', async ({ page }) => {
    await stubEngine(page);
    await page.goto('/');
    await page.goto('/book');
    await page.waitForURL(HOTELOGIX_URL);
    await page.goBack();
    expect(new URL(page.url()).pathname).toBe('/');
  });

  test('the page itself: no iframe, noindex, no-referrer, fallback link, no JavaScript refresh', async ({ request }) => {
    const res = await request.get('/book');
    expect(res.status()).toBe(200);
    const html = await res.text();
    expect(html).toContain('<meta name="robots" content="noindex"');
    expect(html).toContain('<meta name="referrer" content="no-referrer"');
    expect(html).not.toMatch(/<iframe/i);
    expect(html).toContain(`<meta http-equiv="refresh" content="0;url=${HOTELOGIX_URL}"`);
  });

  test('fallback link has the exact URL and sends no Referer; every copy of the URL matches the constant', async ({ page, request }) => {
    // Read the served HTML: with JavaScript off the meta refresh would already have left the page.
    const html = await (await request.get('/book')).text();
    const tag = html.match(/<a [^>]*id="continue-booking"[^>]*>[^<]*<\/a>/)?.[0] ?? '';
    expect(tag, 'fallback link present').toContain('Continue to booking');
    expect(tag).toContain(`href="${HOTELOGIX_URL}"`);
    expect(tag).toMatch(/rel="[^"]*noopener[^"]*"/);
    expect(tag).toMatch(/rel="[^"]*noreferrer[^"]*"/);
    expect(tag).toContain('referrerpolicy="no-referrer"');

    // The constant in site-config.js (used by the JavaScript redirect) matches the literal copies.
    await stubEngine(page);
    await page.goto('/');
    expect(await page.evaluate(() => (window as any).SITE.HOTELOGIX_URL)).toBe(HOTELOGIX_URL);
  });

  test('without JavaScript the meta refresh takes the visitor to the Hotelogix URL', async ({ browser }) => {
    const ctx = await browser.newContext({ javaScriptEnabled: false });
    const page = await ctx.newPage();
    await stubEngine(page);
    await page.goto('/book');
    await page.waitForURL(HOTELOGIX_URL);
    await ctx.close();
  });
});

test.describe('No CTA points to /enquire', () => {
  for (const path of ['/', '/christmas-2026/', '/workation', '/climb', '/explore', '/menu', '/gatherings']) {
    test(`${path}`, async ({ page }) => {
      await page.goto(path);
      expect(await page.locator('a[href^="/enquire"], a[href*="idanbarnsuites.com/enquire"]').count()).toBe(0);
    });
  }
});
