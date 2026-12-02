import { test, expect } from './fixtures';
import { BOOKING_URL, HOTELOGIX_URL } from '../support/site';
import { checkWhatsAppLink } from '../support/links';

// Every primary Book Now button goes to our own /book page in the same tab. The Hotelogix address
// appears only on /book (see book-page.spec.ts), where it must be reached with no Referer.
for (const [name, path, expected] of [
  ['homepage', '/', 4],
  ['Christmas page', '/christmas-2026/', 4],
] as const) {
  test.describe(`Hotelogix links: ${name}`, () => {
    test('every booking link goes to /book in the same tab', async ({ page }) => {
      await page.goto(path);
      const links = page.locator('[data-hotelogix]');
      await expect(links).toHaveCount(expected);
      for (const link of await links.all()) {
        await expect(link).toHaveAttribute('href', BOOKING_URL);
        await expect(link).not.toHaveAttribute('href', /staygrid|\/enquire/);
        await expect(link).not.toHaveAttribute('target', /.*/);
      }
    });

    test('WhatsApp links are untouched by the Hotelogix rules and well formed', async ({ page }) => {
      await page.goto(path);
      const links = page.locator('[data-whatsapp]');
      await expect(links).not.toHaveCount(0);
      for (const wa of await links.all()) {
        await expect(wa).not.toHaveAttribute('referrerpolicy', /.*/);
        expect(checkWhatsAppLink((await wa.getAttribute('href')) ?? '').problems, 'WhatsApp link structure').toEqual([]);
      }
    });
  });
}

// If this fails while the site tests above pass, the problem is on the Hotelogix side
// (their booking engine is returning its error page), not in our website.
test('HOTELOGIX SIDE: booking URL with no Referer does not end on the error page', async ({ request }) => {
  const res = await request.get(HOTELOGIX_URL);
  expect(
    res.url(),
    'Hotelogix returned its error page for our booking URL. This is a Hotelogix service or configuration problem, not a website problem.'
  ).not.toContain('/error/index/ec/');
  expect(res.status()).toBe(200);
});
