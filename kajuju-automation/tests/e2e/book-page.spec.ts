import { test, expect } from './fixtures';
import { HOTELOGIX_URL } from '../support/site';
import { checkWhatsAppLink } from '../support/links';

/**
 * /book wraps the Hotelogix booking engine in an iframe. Hotelogix rejected visitors from this
 * subdomain until no Referer was sent, so the iframe and the new tab link must both send none.
 * The engine itself is stubbed here so the test checks our page, not Hotelogix.
 */
test.describe('Booking page (/book)', () => {
  test.beforeEach(async ({ page }) => {
    await page.route(/^https:\/\/booking\.staygrid\.com\//, (route) =>
      route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>engine stub</title>' })
    );
    await page.goto('/book');
  });

  test('loads with the branded nav, the engine iframe and the footer', async ({ page }) => {
    await expect(page).toHaveTitle(/Book/);
    await expect(page.locator('.site-nav')).toBeVisible();
    await expect(page.locator('footer')).toBeVisible();
    await expect(page.locator('iframe#booking-engine')).toBeVisible();
  });

  test('iframe and new tab fallback use the exact Hotelogix URL and send no Referer', async ({ page }) => {
    const frame = page.locator('iframe#booking-engine');
    await expect(frame).toHaveAttribute('src', HOTELOGIX_URL);
    await expect(frame).toHaveAttribute('referrerpolicy', 'no-referrer');
    await expect(frame).toHaveAttribute('title', /.+/);

    const fallback = page.getByRole('link', { name: 'Open booking in a new tab' });
    await expect(fallback).toBeVisible();
    await expect(fallback).toHaveAttribute('href', HOTELOGIX_URL);
    await expect(fallback).toHaveAttribute('target', '_blank');
    await expect(fallback).toHaveAttribute('rel', /noopener/);
    await expect(fallback).toHaveAttribute('rel', /noreferrer/);
    await expect(fallback).toHaveAttribute('referrerpolicy', 'no-referrer');
  });

  test('offers a well formed WhatsApp option', async ({ page }) => {
    const wa = page.locator('main a[data-whatsapp]');
    await expect(wa).toBeVisible();
    await expect(wa).not.toHaveAttribute('referrerpolicy', /.*/);
    expect(checkWhatsAppLink((await wa.getAttribute('href')) ?? '').problems).toEqual([]);
  });

  test('nothing on /book or in its nav links to /enquire', async ({ page }) => {
    expect(await page.locator('a[href^="/enquire"], a[href*="idanbarnsuites.com/enquire"]').count()).toBe(0);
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
