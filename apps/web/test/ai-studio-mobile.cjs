const assert = require('node:assert/strict');
const { chromium } = require(process.env.UI_PLAYWRIGHT_ROOT + '/node_modules/playwright');
const origin = process.env.UI_ORIGIN || 'http://127.0.0.1:3000';
const conversation = { id: 'demo-idea', title: 'A long saved idea for a wedding blouse', updatedAt: '2026-01-01T00:00:00Z' };
const requirements = {
  garmentType: 'Blouse', serviceType: 'CUSTOM_STITCHING', occasion: 'Wedding', budgetMax: 2000,
  preferredDeliveryDays: 7, pincode: '110086',
  design: { neckline: 'Square neck', sleeveType: 'Full sleeves', embroidery: 'Light embroidery', color: 'Blue', silhouette: 'Fitted' },
  additionalInstructions: 'Stitch a fitted blouse with full sleeves', missingInformation: [], uncertainty: [],
};
const gig = {
  id: 'demo-gig', slug: 'demo-tailor', title: 'Wedding blouse tailoring and custom embroidery',
  categoryId: 'demo-category', serviceType: 'CUSTOM_STITCHING',
  tailor: { id: 'demo-tailor', slug: 'demo-tailor', shopName: 'An independent tailoring shop with custom embroidery' },
  rating: 4.5, reviewCount: 2,
  packages: ['BASIC', 'STANDARD', 'PREMIUM'].map((tier, i) => ({
    tier, title: tier, pricePaise: String(120000 + i * 30000), deliveryDays: 6 + i, revisions: 1,
  })),
};

async function mock(page) {
  const messages = [];
  await page.route('**/api/v1/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    let json;
    if (path.endsWith('/auth/me')) json = { id: 'demo-user', name: 'Mobile Fixture', phone: '+910000000000', roles: ['customer'], tailorIds: [] };
    else if (path.endsWith('/ai/config')) json = { enabled: true, maxImages: 3, maxImageBytes: 5242880, dailyLimit: 30 };
    else if (path.endsWith('/ai/conversations')) json = request.method() === 'POST' ? conversation : [conversation];
    else if (path.endsWith('/ai/conversations/demo-idea')) json = { ...conversation, requirements, referenceImageIds: [], brief: null, confirmedAt: null, messages: [] };
    else if (path.endsWith('/messages')) {
      messages.push(request.postDataJSON());
      json = { enabled: true, reply: 'Compare style options and tailoring packages carefully. '.repeat(25), requirements, recommendations: [gig] };
    } else if (path.includes('/notifications')) json = { items: [], unreadCount: 0, soundEnabled: false };
    else return route.fulfill({ status: 404, json: { message: 'Fixture endpoint not found' } });
    return route.fulfill({ json });
  });
  return messages;
}

async function mobile(browser, width) {
  const height = 700;
  const page = await browser.newPage({ viewport: { width, height }, isMobile: true, hasTouch: true });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const submitted = await mock(page);
  await page.goto(origin + '/ai-studio', { waitUntil: 'domcontentloaded' });
  const nav = page.getByRole('navigation', { name: 'StitchMate mobile tabs' });
  const ideas = page.locator('.ai-history-mobile');
  await nav.waitFor();
  await ideas.getByText('Saved ideas (1)').click();
  await ideas.getByRole('button', { name: /A long saved idea/ }).click();
  assert.equal(await ideas.evaluate(el => el.open), false, 'opening a conversation closes the phone history');
  const input = page.getByRole('textbox', { name: 'Your tailoring request' });
  const send = page.getByRole('button', { name: 'Send', exact: true });
  await input.waitFor();
  await input.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await input.focus();
  await nav.waitFor({ state: 'hidden' });
  assert.equal(parseFloat(await input.evaluate(el => getComputedStyle(el).fontSize)), 16, 'iOS focus does not need to zoom the small input');
  await input.fill('I need a mobile-friendly wedding blouse.');
  // Chromium has no OS virtual keyboard in headless mode; shrink the visible viewport instead.
  await page.setViewportSize({ width, height: 390 });
  await page.waitForFunction(() => {
    const el = document.querySelector('.ai-composer button[type=submit]');
    if (!el) return false;
    const rect = el.getBoundingClientRect();
    const h = window.visualViewport?.height ?? window.innerHeight;
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return rect.top >= 0 && rect.bottom <= h && hit && el.contains(hit);
  });
  await send.click();
  await page.getByText(gig.title).waitFor({ timeout: 10_000 });
  assert.equal(submitted.length, 1, 'one request comes from the visible Send action');
  await page.setViewportSize({ width, height });
  await nav.waitFor();
  await page.getByRole('button', { name: /BASIC/ }).click();
  const action = page.getByRole('button', { name: /Confirm brief/ });
  await action.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  assert.equal(await action.evaluate(el => el.scrollWidth <= el.clientWidth + 1), true, 'booking label fits inside the action');
  await action.click({ trial: true }); // Check the fixed tab bar does not obstruct clicking; don't submit a booking.
  const layout = await page.evaluate(() => ({
    viewport: window.innerWidth,
    document: document.documentElement.scrollWidth,
    overflow: Array.from(document.querySelectorAll('.ai-chat, .ai-composer-actions, .ai-gig-card, .ai-packages')).some(el => el.scrollWidth > el.clientWidth + 1),
  }));
  assert.ok(layout.document <= layout.viewport + 1 && !layout.overflow, JSON.stringify(layout));
  assert.deepEqual(errors, []);
  console.log('PASS AI Studio phone', width, 'history, keyboard-sized composer, long reply, packages, and booking action');
  await page.close();
}

(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'], executablePath: process.env.UI_CHROMIUM_PATH || undefined });
  try {
    for (const width of [320, 390]) await mobile(browser, width);
    const desktop = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await mock(desktop);
    await desktop.goto(origin + '/ai-studio', { waitUntil: 'domcontentloaded' });
    await desktop.getByRole('button', { name: /A long saved idea/ }).waitFor();
    assert.equal(await desktop.locator('.ai-history-mobile').isVisible(), false);
    const tracks = await desktop.locator('.ai-workspace').evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' '));
    assert.equal(tracks.length, 2, 'desktop keeps its history sidebar and chat columns');
    console.log('PASS AI Studio desktop sidebar and two-column workspace');
    await desktop.close();
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
