'use strict';

/**
 * Test Suite : ShopLC Staging — Email OTP Login + Place Order
 * File       : tests/login-and-order.spec.js
 *
 * Self-healing sign-in strategy (3-tier):
 *   Tier 1 — Normal flow: Sign In dropdown → "Other sign in options"
 *             (works when shop.app is reachable)
 *   Tier 2 — Direct account login: navigate to /account/login
 *             (Shopify classic login page that shows email OTP form)
 *   Tier 3 — shop.app handled in-page: if shop.app is reachable but
 *             opened as popup, interact with it there
 *
 *  shop.app is Shopify's identity server. If the corporate network
 *  blocks it, Tier 2 bypasses the dropdown and hits /account/login
 *  directly, which on many Shopify stores shows the same OTP form.
 *
 *  OTP is retrieved from Mailinator — a free public inbox service.
 *  Email: LOGIN_EMAIL (any @mailinator.com address). No signup needed.
 */

const { test, expect } = require('@playwright/test');

// ── Constants ─────────────────────────────────────────────────────────────────

const BASE_URL    = 'https://shoplcus-stagingstore.myshopify.com';
const STORE_URL   = `${BASE_URL}/?_ab=0&_fd=0&_sc=1&preview_theme_id=159293178111`;
const PDP_URL     = `${BASE_URL}/products/brown-antique-pen-set-includeed-feather-pen-pen-holder-5-extra-nibs-and-15ml-black-ink-bottle?variant=48310538928383`;
const ACCOUNT_LOGIN_URL = `${BASE_URL}/account/login`;
const LOGIN_EMAIL = 'shoplc.automation@mailinator.com';
 
const FIRST_NAME   = 'Tarun';
const LAST_NAME    = 'Tarun';
const STREET       = '100 Michael Angelo Way';
const APT          = 'Suite 400';
const CITY         = 'Austin';
const STATE        = 'Texas';
const ZIP          = '78728';
const PHONE        = '4125216666';
const CARD_NUMBER  = '378282246310005';
const CARD_EXPIRY  = '11/33';
const CARD_CVV     = '1234';
const NAME_ON_CARD = 'Tarun';
 
// ── Helpers ───────────────────────────────────────────────────────────────────
 
async function injectAntiBot(page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => undefined, configurable: true });
    if (!window.chrome) {
      window.chrome = { runtime: {}, loadTimes: () => {}, csi: () => {} };
    }
  });
}
 
async function screenshot(page, name) {
  try {
    const ts   = new Date().toISOString().replace(/[:.]/g, '-');
    const dir  = 'test-results/screenshots';
    const file = `${dir}/${name.replace(/\s+/g, '_')}_${ts}.png`;
    await require('fs').promises.mkdir(dir, { recursive: true });
    await page.screenshot({ path: file, fullPage: false });
    console.log(`    📸 ${name}`);
  } catch { /* ignore */ }
}
 
function resolveLocator(page, s) {
  if      (s.type === 'role')        return page.getByRole(s.value, s.opts || {});
  else if (s.type === 'label')       return page.getByLabel(s.value, s.opts || {});
  else if (s.type === 'placeholder') return page.getByPlaceholder(s.value, s.opts || {});
  else if (s.type === 'text')        return page.getByText(s.value, s.opts || {});
  else if (s.type === 'css')         return page.locator(s.value);
  else if (s.type === 'xpath')       return page.locator(`xpath=${s.value}`);
  return null;
}
 
async function clickElement(page, label, strategies, clickOpts = {}) {
  const clickTimeout = clickOpts.clickTimeout || 15_000;
  const skipForce    = clickOpts.skipForce    || false;

  // Pass 1 – normal
  for (const s of strategies) {
    try {
      const el = resolveLocator(page, s)?.first();
      if (!el) continue;
      if (!await el.isVisible({ timeout: 6_000 }).catch(() => false)) continue;
      await el.scrollIntoViewIfNeeded({ timeout: 4_000 }).catch(() => {});
      await el.click({ force: false, timeout: clickTimeout });
      console.log(`    🖱  Clicked: "${label}"`);
      return el;
    } catch { /* try next */ }
  }
 
  if (skipForce) {
    await screenshot(page, 'FAIL_click_' + label.replace(/\s/g, '_'));
    throw new Error(`clickElement: "${label}" — all strategies exhausted`);
  }

  // Pass 2 – force (only when skipForce is false; not used for header nav buttons)
  for (const s of strategies) {
    try {
      const el = resolveLocator(page, s)?.first();
      if (!el) continue;
      if ((await el.count().catch(() => 0)) === 0) continue;
      await el.scrollIntoViewIfNeeded({ timeout: 4_000 }).catch(() => {});
      await el.click({ force: true, timeout: clickTimeout });
      console.log(`    🖱  Force-clicked: "${label}"`);
      return el;
    } catch { /* try next */ }
  }
 
  await screenshot(page, `FAIL_click_${label}`);
  throw new Error(`clickElement: "${label}" — all strategies exhausted`);
}
 
async function enterText(page, label, strategies, value, opts = {}) {
  const timeout = opts.timeout || 8_000;
  for (const s of strategies) {
    try {
      const el = resolveLocator(page, s)?.first();
      if (!el) continue;
      if (!await el.isVisible({ timeout }).catch(() => false)) continue;
      await el.scrollIntoViewIfNeeded({ timeout: 4_000 }).catch(() => {});
      await el.clear({ timeout: 4_000 }).catch(() => {});
      await el.fill(value);
      console.log(`    ✏  "${label}" = "${value}"`);
      return el;
    } catch { /* try next */ }
  }
  await screenshot(page, `FAIL_fill_${label}`);
  throw new Error(`enterText: "${label}" — all strategies exhausted`);
}
 
async function dismissCookieConsent(page) {
  try {
    for (const selector of [
      '[role="alertdialog"] button',
      '[class*="cookie"] button',
      '[id*="cookie"] button',
      '[class*="privacy"] button',
      '[class*="consent"] button',
    ]) {
      const btn = page.locator(selector).filter({ hasText: /accept|agree|got it|ok/i }).first();
      if (await btn.isVisible({ timeout: 3_000 }).catch(() => false)) {
        await btn.click({ force: true, timeout: 6_000 });
        await page.waitForTimeout(600);
        console.log('    🍪 Cookie consent dismissed ✓');
        return;
      }
    }
    // fallback: dismiss by pressing Escape
    const dialog = page.getByRole('alertdialog').first();
    if (await dialog.isVisible({ timeout: 3_000 }).catch(() => false)) {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
    }
  } catch { /* no dialog */ }
}
 
async function closeCartIfOpen(page) {
  try {
    const cartDialog = page.locator(
      'dialog[aria-label*="Cart" i], [role="dialog"][class*="cart" i], ' +
      '.cart-drawer:not([hidden]):not([aria-hidden="true"])'
    ).first();
    if (!await cartDialog.isVisible({ timeout: 3_000 }).catch(() => false)) return;
 
    const closeBtn = cartDialog.getByRole('button', { name: /close/i });
    if (await closeBtn.isVisible({ timeout: 2_000 }).catch(() => false)) {
      await closeBtn.click({ force: true });
    } else {
      await page.keyboard.press('Escape');
    }
    await cartDialog.waitFor({ state: 'hidden', timeout: 5_000 }).catch(() => {});
    console.log('    🛒 Cart closed ✓');
    await page.waitForTimeout(400);
  } catch { /* no cart dialog */ }
}
 
async function iframeFillByRole(page, label, textboxName, value) {
  const deadline = Date.now() + 25_000;
  while (Date.now() < deadline) {
    const count = await page.locator('iframe').count().catch(() => 0);
    for (let i = 0; i < count; i++) {
      try {
        const frame   = page.frameLocator('iframe').nth(i);
        const input   = frame.getByRole('textbox', { name: new RegExp(textboxName, 'i') });
        if (!await input.isVisible({ timeout: 800 }).catch(() => false)) continue;
        await input.clear({ timeout: 2_000 }).catch(() => {});
        await input.fill(value);
        console.log(`    ✏  [iframe:${i}] "${label}"`);
        return;
      } catch { /* next iframe */ }
    }
    await page.waitForTimeout(2_000);
  }
  throw new Error(`iframeFill timeout: "${label}"`);
}
 
async function getOTPFromMailinator(context, emailAddress) {
  const username = emailAddress.split('@')[0];
  console.log(`
    📬 Mailinator → ${emailAddress}`);
  const mailPage = await context.newPage();
  await injectAntiBot(mailPage);

  try {
    let otp = null;

    for (let attempt = 1; attempt <= 5; attempt++) {
      console.log(`    📧 Inbox check ${attempt}/5…`);

      await mailPage.goto(
        `https://www.mailinator.com/v4/public/inboxes.jsp?to=${username}`,
        { waitUntil: 'domcontentloaded', timeout: 30_000 }
      );
      await mailPage.waitForTimeout(2_000);

      // Wait for inbox rows — Mailinator uses a striped table
      const rowSel = 'table.table-striped tbody tr, table tbody tr[id], .inbox-item';
      await mailPage.waitForSelector(rowSel, { timeout: 10_000 }).catch(() => {});

      const firstRow = mailPage.locator(rowSel).first();
      if (!await firstRow.isVisible({ timeout: 4_000 }).catch(() => false)) {
        if (attempt < 5) {
          console.log('    ⏳ Inbox empty — waiting 6 s…');
          await mailPage.waitForTimeout(6_000);
        }
        continue;
      }

      await firstRow.click({ force: true });
      await mailPage.waitForTimeout(2_500);
      await screenshot(mailPage, `mailinator_inbox_${attempt}`);

      // Mailinator renders the email body inside #email_iframe
      let bodyText = '';
      const hasIframe = await mailPage.locator('#email_iframe').isVisible({ timeout: 4_000 }).catch(() => false);
      if (hasIframe) {
        bodyText = await mailPage
          .frameLocator('#email_iframe')
          .locator('body')
          .textContent({ timeout: 8_000 })
          .catch(() => '');
      }

      // Fallback: direct selectors for non-iframe layouts
      if (!bodyText.trim()) {
        bodyText = await mailPage
          .locator('#msg-body, .message-body, [id*="msgBody"], [class*="message-body"], .email-body')
          .first()
          .textContent({ timeout: 5_000 })
          .catch(async () => mailPage.locator('body').textContent().catch(() => ''));
      }

      console.log(`    📄 "${bodyText?.substring(0, 140)}"`);

      // Match exactly 6 consecutive digits
      const match = bodyText?.match(/\b(\d{6})\b/);
      if (match) {
        otp = match[1];
        console.log(`    🔑 OTP: ${otp}`);
        break;
      }

      if (attempt < 5) {
        console.log('    ⏳ No OTP in email — waiting 6 s…');
        await mailPage.waitForTimeout(6_000);
      }
    }

    if (!otp) {
      await screenshot(mailPage, 'FAIL_mailinator_no_otp');
      throw new Error('[Mailinator] OTP not found after 5 attempts');
    }
    return otp;
  } finally {
    await mailPage.close().catch(() => {});
  }
}

 
async function enterOTP(page, otp) {
  // The Shopify authentication page shows: textbox "6-digit code" (from ARIA snapshot).
  // Try role-based match first, then CSS fallbacks.
  const byRole = page.getByRole('textbox', { name: /6.digit|code|otp|verification/i }).first();
  if (await byRole.isVisible({ timeout: 4_000 }).catch(() => false)) {
    await byRole.fill(otp);
    console.log(`    🔑 OTP (role-textbox): ${otp}`);
    // The page also has a "Submit" button — click it after filling
    const submitBtn = page.getByRole('button', { name: /submit|verify|continue/i }).first();
    if (await submitBtn.isVisible({ timeout: 3_000 }).catch(() => false)) {
      await submitBtn.click({ force: true });
    }
    return;
  }
 
  // Single combined field (other selectors)
  const single = page.locator(
    'input[autocomplete="one-time-code"], input[name="code"], ' +
    'input[id*="verification" i], input[id*="otp" i], input[id*="token" i]'
  ).first();
  if (await single.isVisible({ timeout: 5_000 }).catch(() => false)) {
    await single.fill(otp);
    console.log(`    🔑 OTP (single): ${otp}`);
    await page.getByRole('button', { name: /submit|verify|continue/i }).first()
      .click({ force: true }).catch(() => {});
    return;
  }
 
  // Six individual 1-char inputs
  const digits = page.locator(
    'input[data-index], input[aria-label*="digit" i], ' +
    'input[maxlength="1"][type="tel"], input[maxlength="1"][type="text"], ' +
    'input[maxlength="1"][type="number"]'
  );
  const count = await digits.count().catch(() => 0);
  if (count >= 6) {
    for (let i = 0; i < Math.min(otp.length, count); i++) {
      await digits.nth(i).fill(otp[i]).catch(() => {});
    }
    console.log(`    🔑 OTP (${count} boxes): ${otp}`);
    await digits.last().press('Tab').catch(() => {});
    await page.getByRole('button', { name: /submit|verify|continue/i }).first()
      .click({ force: true }).catch(() => {});
    return;
  }
 
  // Fallback – any visible text input on the screen
  const fallback = page.locator('input[type="text"], input[type="number"], input[type="tel"]').first();
  if (await fallback.isVisible({ timeout: 3_000 }).catch(() => false)) {
    await fallback.fill(otp);
    console.log(`    🔑 OTP (fallback): ${otp}`);
    await page.getByRole('button', { name: /submit|verify|continue/i }).first()
      .click({ force: true }).catch(() => {});
    return;
  }
 
  throw new Error('[enterOTP] No OTP input found on page');
}
 
// ─────────────────────────────────────────────────────────────────────────────
// waitForCheckoutForm — ensures the shipping form is fully rendered & interactive
// before any field-filling begins. Tries multiple known anchors across both
// Shopify's new one-page checkout and classic multi-step checkout.
// ─────────────────────────────────────────────────────────────────────────────
 
async function waitForCheckoutForm(page) {
  console.log('    ⏳ Waiting for checkout form to be ready…');
 
  // Any of these being attached + visible means the form is rendered
  const formAnchorSelector = [
    // New one-page checkout (2023+)
    'input[autocomplete="given-name"]',
    'input[autocomplete="family-name"]',
    'input[placeholder*="First name" i]',
    'input[placeholder*="Last name" i]',
    // Classic multi-step checkout
    '#checkout_shipping_address_first_name',
    '#checkout_shipping_address_last_name',
    // Generic fallback — any labelled text input in a form
    'form input[type="text"]:not([type="hidden"])',
    'form input[type="email"]:not([type="hidden"])',
  ].join(', ');
 
  // Wait up to 60 s for any anchor to appear
  await page.waitForSelector(formAnchorSelector, {
    state: 'visible',
    timeout: 60_000,
  }).catch(() => console.log('    ⚠ Form anchor wait timed out — attempting fill anyway'));
 
  // Extra settle time so React/Vue hydration completes and fields become editable
  await page.waitForTimeout(2_000);
  console.log('    ✅ Checkout form ready');
}
 
// ─────────────────────────────────────────────────────────────────────────────
// Core: performLogin
// Self-healing 3-tier sign-in with automatic shop.app bypass
// ─────────────────────────────────────────────────────────────────────────────
 
async function performLogin(page, context) {
  console.log('\n  [Login] Starting self-healing sign-in…');

  // Intercept shop.app at the network level.
  // shop.app is Shopify's identity server; on corporate networks the TCP
  // connection is often blocked, causing the browser to hang for 2+ minutes
  // before showing chrome-error://, which invalidates the Playwright page.
  // By fulfilling immediately with 503 we prevent that page-crash.
  const _shopAppHandler = route => route.fulfill({
    status: 503,
    headers: { 'content-type': 'text/plain' },
    body: 'shop.app intercepted – not accessible on this network',
  });
  await page.route(/shop\.app/, _shopAppHandler);

  // ── TIER 1: Normal dropdown flow ─────────────────────────────────────────
  // Screenshots proved the "Account" dropdown appears with
  // "Sign in with shop" and "Other sign in options".
  // "Other sign in options" navigates to shop.app (Shopify identity server).
  // If shop.app is reachable, proceed there.
  // If shop.app is blocked (ERR_CONNECTION_TIMED_OUT), switch to Tier 2.
 
  // Register a listener to catch any navigation away from the store.
  let shopAppNavigated = false;
  const navHandler = (frame) => {
    if (frame === page.mainFrame() && frame.url().includes('shop.app')) {
      shopAppNavigated = true;
    }
  };
  page.on('framenavigated', navHandler);
 
  try {
    // Click the "Sign in" header button (opens "Account" dropdown).
    // skipForce: true prevents Pass 2 force-clicking hidden links that could
    // navigate to shop.app, which is blocked and crashes the page context.
    await clickElement(page, 'Sign In (header)', [
      { type: 'role',  value: 'button', opts: { name: /sign.?in/i } },
      { type: 'role',  value: 'link',   opts: { name: /sign.?in|log.?in|account/i } },
      { type: 'text',  value: /sign in/i },
      { type: 'css',   value: 'header a[href*="/account"], nav a[href*="/account"]' },
      { type: 'css',   value: 'a[href="/account"], a[href="/account/login"]' },
      { type: 'css',   value: '[aria-label*="account" i], [aria-label*="log in" i], [aria-label*="sign in" i]' },
      { type: 'css',   value: '[class*="signin"], [class*="sign-in"], [class*="header__account"]' },
      { type: 'xpath', value: '//header//button[contains(., "Sign in")] | //header//a[contains(@href,"/account")]' },
    ], { skipForce: true });
 
    await page.waitForTimeout(1_500);
    await screenshot(page, 'login_t1_dropdown');
 
    // Click "Other sign in options" in the dropdown
    await clickElement(page, 'Other sign in options', [
      // From the screenshot, this is the second option in the "Account" popup
      { type: 'role', value: 'button', opts: { name: /other sign.?in options/i } },
      { type: 'role', value: 'link',   opts: { name: /other sign.?in/i } },
      { type: 'text', value: /other sign.?in options/i },
      { type: 'text', value: /other sign in/i },
    ]);
 
    // Brief pause then check if we navigated to shop.app
    await page.waitForTimeout(4_000);
 
  } catch (e) {
    console.log(`    ⚠ Tier 1 click error: ${e.message}`);
  } finally {
    page.off('framenavigated', navHandler);
  }
 
  await screenshot(page, 'login_t1_post_click');
 
  // ── Detect shop.app navigation ──────────────────────────────────────────
  const currentUrl = page.url();
  const onShopApp  = currentUrl.includes('shop.app') || shopAppNavigated;
 
  if (onShopApp) {
    console.log('    ⚠ Navigated to shop.app — checking reachability…');
 
    // Give shop.app 8 s to load (maybe it's just slow)
    const loaded = await page.waitForFunction(
      () => document.readyState === 'complete' && !document.title.includes("can't be reached"),
      { timeout: 8_000, polling: 1_000 }
    ).then(() => true).catch(() => false);
 
    if (loaded) {
      console.log('    ✅ shop.app loaded — handling login there');
      try {
        return await handleShopAppLogin(page, context);
      } finally {
        await page.unroute(/shop\.app/, _shopAppHandler).catch(() => {});
      }
    }

    // shop.app is blocked — switch to Tier 2
    console.log('    ❌ shop.app blocked (intercepted) — Tier 2: /account/login');
    try {
      await page.goto(ACCOUNT_LOGIN_URL, { waitUntil: 'domcontentloaded', timeout: 40_000 });
    } catch (e) {
      console.log(`    ⚠ Tier 1 fallback goto error: ${e.message.slice(0, 80)}`);
    }
    await page.waitForTimeout(2_000);
    await screenshot(page, 'login_t2_account_login');
  }

  // ── TIER 2: /account/login direct (classic or new email OTP form) ────────
  console.log('\n  [Login] Tier 2 — handling /account/login page…');

  // Always navigate to /account/login if not already there
  const curUrl2 = page.url();
  if (!curUrl2.includes('/account/login') && !curUrl2.includes('shop.app')) {
    console.log(`    Navigating directly to ${ACCOUNT_LOGIN_URL}…`);
    try {
      await page.goto(ACCOUNT_LOGIN_URL, { waitUntil: 'domcontentloaded', timeout: 40_000 });
    } catch (e) {
      const afterUrl = page.url();
      console.log(`    ⚠ Goto error: ${e.message.slice(0, 80)} (URL: ${afterUrl})`);
      // If we are not on a useful page, abort
      if (!afterUrl.includes('/account') && !afterUrl.includes('shop.app')) {
        await page.unroute(/shop\.app/, _shopAppHandler).catch(() => {});
        throw new Error(`[Login] Cannot reach ${ACCOUNT_LOGIN_URL}: ${e.message.slice(0, 80)}`);
      }
    }
    await page.waitForTimeout(2_000);
    await screenshot(page, 'login_t2_direct_nav');
  }
  try {
    return await handleAccountLoginPage(page, context);
  } finally {
    await page.unroute(/shop\.app/, _shopAppHandler).catch(() => {});
  }
}
 
// ─────────────────────────────────────────────────────────────────────────────
// Handle the /account/login page (classic Shopify OR new OTP form)
// ─────────────────────────────────────────────────────────────────────────────
 
async function handleAccountLoginPage(page, context) {
  const url = page.url();
  console.log(`    Account login page: ${url}`);
 
  // If redirected to shop.app, check whether the actual login form loaded.
  // With the route interceptor active, shop.app returns 503 immediately, so
  // we detect the blocked state by looking for the email input instead of
  // waiting for a TCP timeout.
  if (url.includes('shop.app')) {
    await page.waitForLoadState('domcontentloaded', { timeout: 8_000 }).catch(() => {});
    const hasLoginForm = await page.locator(
      'input[type="email"], input[name="email"], input[placeholder*="Email" i]'
    ).isVisible({ timeout: 5_000 }).catch(() => false);

    if (hasLoginForm) {
      console.log('    ✅ shop.app login form present — proceeding');
      return await handleShopAppLogin(page, context);
    }
    // shop.app either blocked or intercepted — no usable form
    const bodySnippet = await page.locator('body').textContent({ timeout: 3_000 }).catch(() => '');
    throw new Error(
      '[Login] shop.app is not accessible (no login form found). ' +
      `Page body: "${bodySnippet.slice(0, 80)}". ` +
      'Check network access to shop.app or use a VPN.'
    );
  }
 
  // Wait for the email/username input on the page
  // On the Shopify Customer Accounts (new) /account/login page the field has
  // placeholder="Email" (not type="email" or name="email") — include that.
  await page.waitForSelector(
    'input[type="email"], input[name="email"], input[id*="email" i], ' +
    'input[placeholder*="Email" i], input[name="customer[email]"]',
    { timeout: 20_000 }
  );
 
  await screenshot(page, 'login_t2_form_ready');
 
  // Fill the email field
  await enterText(page, 'Email (/account/login)', [
    { type: 'placeholder', value: /^email$/i },          // Customer Accounts new
    { type: 'role',        value: 'textbox', opts: { name: /email/i } },
    { type: 'label',       value: /email/i },
    { type: 'css',         value: 'input[type="email"]' },
    { type: 'css',         value: 'input[name="email"]' },
    { type: 'css',         value: 'input[placeholder*="Email" i]' },
    { type: 'css',         value: 'input[name="customer[email]"]' },
  ], LOGIN_EMAIL);
 
  // Check if there's a password field (classic login) or not (OTP/passwordless login)
  const passwordField = page.locator('input[type="password"], input[name="password"]').first();
  const hasPassword   = await passwordField.isVisible({ timeout: 3_000 }).catch(() => false);
 
  if (hasPassword) {
    // Classic login — try to use a magic/passwordless link via "Forgot password?"
    // OR look for an OTP/email login option on this page
    console.log('    Classic login form detected — looking for OTP/magic link option…');
 
    // Look for "email me a one-time password" or similar OTP trigger
    const otpTrigger = page.locator(
      'button, a, [role="button"]'
    ).filter({ hasText: /one.?time|magic.?link|send.*code|email.*login|passwordless/i }).first();
 
    if (await otpTrigger.isVisible({ timeout: 4_000 }).catch(() => false)) {
      await otpTrigger.click({ force: true });
      console.log('    OTP trigger clicked ✓');
      await page.waitForTimeout(2_000);
    } else {
      // Submit the email and wait for OTP (some Shopify flows auto-detect no password)
      console.log('    No OTP trigger — submitting email and waiting for OTP flow…');
      await clickElement(page, 'Login submit', [
        { type: 'role', value: 'button', opts: { name: /sign in|log in|continue/i } },
        { type: 'css',  value: 'button[type="submit"]' },
        { type: 'css',  value: 'input[type="submit"]' },
      ]);
    }
  } else {
    // No password field — OTP / passwordless flow.
    // On the Shopify Customer Accounts (new) login page, the submit is an
    // arrow → button (dark pill) placed INSIDE the email field container.
    // It has no text label — target by type, position, or SVG content.
    console.log('    OTP/passwordless form detected ✓');
    await page.waitForTimeout(1_000);
 
    await clickElement(page, 'Email submit (→)', [
      // Generic submit button selectors (order: most specific → broadest)
      { type: 'css',   value: 'button[type="submit"]' },
      { type: 'css',   value: 'form button:not([type="button"]):not([type="reset"])' },
      { type: 'css',   value: '[class*="submit"], [class*="arrow"], [class*="send"]' },
      { type: 'role',  value: 'button', opts: { name: /continue|next|submit|send|sign.?in/i } },
      { type: 'xpath', value: '//form//button[not(@type="button") and not(@type="reset")]' },
    ]);
  }
 
  await screenshot(page, 'login_t2_submitted');
 
  // Retrieve OTP from Mailinator
  console.log('\n  [Login] Waiting 5 s for Shopify to send OTP email…');
  await page.waitForTimeout(5_000);
 
  const otp = await getOTPFromMailinator(context, LOGIN_EMAIL);
  await page.bringToFront();
  console.log('    Shopify tab restored ✓');
 
  // Wait for OTP input screen.
  // From the error-context ARIA snapshot the exact textbox is:
  //   textbox "6-digit code"  →  role=textbox, name="6-digit code"
  await page.waitForSelector(
    'input[autocomplete="one-time-code"], input[maxlength="1"], ' +
    'input[data-index], input[name="code"], input[aria-label*="digit" i], ' +
    'input[aria-label*="code" i]',
    { timeout: 25_000 }
  ).catch(() => console.log('    ⚠ OTP selector wait timed out — attempting fill'));
 
  await screenshot(page, 'login_t2_otp_screen');
  await enterOTP(page, otp);
 
  await page.waitForTimeout(4_000);
  await page.waitForLoadState('domcontentloaded', { timeout: 30_000 }).catch(() => {});
 
  const loggedIn = await page.locator(
    '[class*="account"], [href*="logout"], button:has-text("Sign out"), a:has-text("My Account")'
  ).first().isVisible({ timeout: 8_000 }).catch(() => false);
 
  console.log(loggedIn ? '    ✅ Login confirmed ✓' : '    ⚠ Login indicator absent — continuing');
  await screenshot(page, 'login_complete');
}
 
// ─────────────────────────────────────────────────────────────────────────────
// Handle shop.app login page (when accessible)
// ─────────────────────────────────────────────────────────────────────────────
 
async function handleShopAppLogin(page, context) {
  console.log('\n  [Login] Handling shop.app login UI…');
  await screenshot(page, 'login_shopapp');
 
  // Find email input on shop.app
  await page.waitForSelector('input[type="email"], input[name="email"]', { timeout: 15_000 });
 
  await enterText(page, 'Email (shop.app)', [
    { type: 'role',  value: 'textbox', opts: { name: /email/i } },
    { type: 'css',   value: 'input[type="email"]' },
    { type: 'css',   value: 'input[name="email"]' },
  ], LOGIN_EMAIL);
 
  await page.waitForTimeout(1_000);
 
  await clickElement(page, 'Submit (shop.app)', [
    { type: 'role', value: 'button', opts: { name: /continue|next|send/i } },
    { type: 'css',  value: 'button[type="submit"]' },
  ]);
 
  console.log('\n  [Login] Waiting 5 s for OTP email…');
  await page.waitForTimeout(5_000);
 
  const otp = await getOTPFromMailinator(context, LOGIN_EMAIL);
  await page.bringToFront();
 
  await page.waitForSelector(
    'input[autocomplete="one-time-code"], input[maxlength="1"], input[data-index]',
    { timeout: 20_000 }
  ).catch(() => {});
 
  await enterOTP(page, otp);
  await page.waitForTimeout(4_000);
  await page.waitForLoadState('domcontentloaded', { timeout: 30_000 }).catch(() => {});
  console.log('    ✅ shop.app login complete ✓');
}
 
// ─────────────────────────────────────────────────────────────────────────────
// Test
// ─────────────────────────────────────────────────────────────────────────────
 
test.describe('ShopLC Staging — Login via OTP + Place Order', () => {
 
  test('TC-LOGIN-01 | Email OTP login + add to cart + checkout + confirm', async ({
    page, context,
  }) => {
 
    test.setTimeout(300_000);
    await injectAntiBot(page);
 
    // ── STEP 1: Open store ───────────────────────────────────────────────────
    console.log('\n══════════════════════════════════════════════════════════════');
    console.log(' TC-LOGIN-01  |  OTP Login + Place Order');
    console.log('══════════════════════════════════════════════════════════════\n');
    console.log('Step 1 — Open store…');
 
    await page.goto(STORE_URL, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await page.locator('header, nav').first().waitFor({ state: 'visible', timeout: 30_000 });
    console.log(`    ${page.url()}`);
 
    // ── STEP 2: Dismiss cookie consent ──────────────────────────────────────
    console.log('\nStep 2 — Dismiss cookie consent…');
    await dismissCookieConsent(page);
    await screenshot(page, 'step2_post_cookie');
 
    // ── STEP 3: Close stale cart ─────────────────────────────────────────────
    console.log('\nStep 3 — Close stale cart…');
    await closeCartIfOpen(page);
 
    // ── STEPS 4-12: Login (self-healing 3-tier) ──────────────────────────────
    console.log('\nStep 4-12 — Login flow…');
    await performLogin(page, context);
 
    // ── STEP 13: Navigate to PDP ─────────────────────────────────────────────
    // Retry on net::ERR_ABORTED — the post-login account page can still be
    // redirecting when we issue this goto, which aborts the first navigation.
    console.log('\nStep 13 — Navigate to PDP…');
    {
      let lastErr = null;
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          await page.goto(PDP_URL, { waitUntil: 'domcontentloaded', timeout: 60_000 });
          lastErr = null;
          break;
        } catch (err) {
          lastErr = err;
          if (!/ERR_ABORTED|frame was detached|interrupted/i.test(err.message)) throw err;
          console.log(`    ⚠ PDP navigation aborted (attempt ${attempt}/3) — waiting 3 s and retrying…`);
          await page.waitForLoadState('domcontentloaded', { timeout: 15_000 }).catch(() => {});
          await page.waitForTimeout(3_000);
        }
      }
      if (lastErr) throw lastErr;
    }
    await page.waitForTimeout(2_000);
    console.log(`    ${page.url()}`);

    // Dismiss cookie consent BEFORE waiting for PDP elements
    await dismissCookieConsent(page);
    await screenshot(page, 'step13_pdp_loaded');

    // ── STEP 14: Wait for PDP Add to Cart button ─────────────────────────────
    console.log('\nStep 14 — Wait for PDP Add to Cart button…');

    // More specific selector: avoid broad button[type="submit"] that matches search/newsletter
    const addToCartSel =
      'button[name="add"], [data-add-to-cart], [class*="add-to-cart"] button, ' +
      'form[action*="/cart/add"] button[type="submit"], ' +
      'button#AddToCart, button.product-form__submit';

    const atcVisible = await page.locator(addToCartSel).first()
      .waitFor({ state: 'visible', timeout: 60_000 })
      .then(() => true)
      .catch(() => false);

    if (!atcVisible) {
      // Fallback: any visible button in a product add-to-cart form
      await page.locator('form[action*="/cart/add"] button').first()
        .waitFor({ state: 'visible', timeout: 20_000 });
    }

    console.log(`    "${await page.title()}"`);
    await screenshot(page, 'step14_pdp_ready');
 
    // ── STEP 15: Add to Cart ─────────────────────────────────────────────────
    console.log('\nStep 15 — Add to Cart…');
    await clickElement(page, 'Add to Cart', [
      { type: 'role', value: 'button', opts: { name: /add to cart/i } },
      { type: 'role', value: 'button', opts: { name: /add to bag/i } },
      { type: 'text', value: /add to cart/i },
      { type: 'css',  value: 'button[name="add"]' },
      { type: 'css',  value: '[class*="add-to-cart"], [data-add-to-cart]' },
    ]);
 
    await page.waitForFunction(
      () => {
        const s = document.querySelector('[aria-label*="Total items in cart" i]');
        if (s) return !/:\s*0\b/.test(s.textContent || '');
        const c = document.querySelector('[class*="cart-count"], [data-cart-count]');
        return c ? parseInt(c.textContent || '0', 10) > 0 : true;
      },
      { timeout: 15_000, polling: 500 }
    ).catch(() => console.log('    ⚠ Cart count unverified'));
 
    console.log('    Cart updated ✓');
    await screenshot(page, 'step15_cart');
 
    // ── STEP 16: Checkout from mini-cart ─────────────────────────────────────
    console.log('\nStep 16 — Checkout from mini-cart…');
    await page.locator(
      'dialog[aria-label*="Cart" i], .cart-drawer:not([aria-hidden="true"]), ' +
      '[class*="cart-drawer"], [class*="CartDrawer"]'
    ).first().waitFor({ state: 'visible', timeout: 15_000 });
 
    await clickElement(page, 'Checkout (mini-cart)', [
      { type: 'role', value: 'button', opts: { name: /checkout/i } },
      { type: 'role', value: 'link',   opts: { name: /checkout/i } },
      { type: 'text', value: /checkout/i },
      { type: 'css',  value: 'input[type="submit"][name="checkout"]' },
      { type: 'css',  value: '[name="checkout"], button[class*="checkout"], a[href*="/checkout"]' },
    ]);
 
    // ── STEP 17: Wait for Shopify checkout ───────────────────────────────────
    console.log('\nStep 17 — Wait for checkout…');
    await page.waitForLoadState('domcontentloaded', { timeout: 60_000 });
 
    // Bot challenge
    await page.waitForFunction(
      () => {
        const h1 = document.querySelector('h1');
        return !h1 || !/verify|checking.*browser|just a moment/i.test(h1.textContent || '');
      },
      { timeout: 40_000, polling: 2_000 }
    ).catch(() => {});
 
    await page.waitForLoadState('domcontentloaded', { timeout: 30_000 }).catch(() => {});
    console.log(`    Checkout: ${page.url()}`);
    await screenshot(page, 'step17_checkout');
 
    // ── FIX: wait for the checkout form to be fully rendered & interactive ───
    await waitForCheckoutForm(page);
 
    // ── STEP 18: Shipping ────────────────────────────────────────────────────
    console.log('\n  [Shipping] Filling form…');
 
    // Email — skip if already pre-filled
    try {
      const emailInput = page.locator(
        'input[type="email"]:not([id*="hint"]), input[autocomplete="email"]'
      ).first();
      const existingEmail = await emailInput.inputValue({ timeout: 3_000 }).catch(() => '');
      if (!existingEmail.trim()) {
        await enterText(page, 'Email (checkout)', [
          { type: 'role',        value: 'textbox', opts: { name: /^email$/i } },
          { type: 'placeholder', value: /^email$/i },
          { type: 'css',         value: 'input[type="email"]:not([id*="hint"])' },
          { type: 'css',         value: 'input[autocomplete="email"]' },
          { type: 'css',         value: '#checkout_email, #email' },
        ], LOGIN_EMAIL, { timeout: 5_000 });
      } else {
        console.log(`    Email pre-filled: "${existingEmail}" ✓`);
      }
    } catch {
      console.log('    Email field absent or pre-filled');
    }
 
    // First Name — broadened selector set to cover new & classic Shopify checkout
    await enterText(page, 'First Name', [
      // New one-page checkout (autocomplete attribute is the most reliable signal)
      { type: 'css',         value: 'input[autocomplete="given-name"]' },
      // Placeholder-based (new checkout renders visible placeholder text)
      { type: 'placeholder', value: /^first\s*name$/i },
      { type: 'placeholder', value: /first/i },
      // ARIA / label
      { type: 'role',        value: 'textbox', opts: { name: /first.?name/i } },
      { type: 'label',       value: /first.?name/i },
      // Classic multi-step checkout IDs / names
      { type: 'css',         value: '#checkout_shipping_address_first_name' },
      { type: 'css',         value: 'input[name="firstName"]' },
      { type: 'css',         value: 'input[name="first_name"]' },
      { type: 'css',         value: 'input[name="shipping[first_name]"]' },
      // data-testid patterns used in some Shopify themes
      { type: 'css',         value: 'input[data-testid*="first" i]' },
      { type: 'css',         value: 'input[id*="firstName" i]' },
      { type: 'css',         value: 'input[id*="first-name" i]' },
      // Generic: first visible text input in the form (last resort)
      { type: 'css',         value: 'form input[type="text"]:first-of-type' },
    ], FIRST_NAME);
 
    // Last Name — same broadened approach
    await enterText(page, 'Last Name', [
      { type: 'css',         value: 'input[autocomplete="family-name"]' },
      { type: 'placeholder', value: /^last\s*name$/i },
      { type: 'placeholder', value: /last/i },
      { type: 'role',        value: 'textbox', opts: { name: /last.?name/i } },
      { type: 'label',       value: /last.?name/i },
      { type: 'css',         value: '#checkout_shipping_address_last_name' },
      { type: 'css',         value: 'input[name="lastName"]' },
      { type: 'css',         value: 'input[name="last_name"]' },
      { type: 'css',         value: 'input[name="shipping[last_name]"]' },
      { type: 'css',         value: 'input[data-testid*="last" i]' },
      { type: 'css',         value: 'input[id*="lastName" i]' },
      { type: 'css',         value: 'input[id*="last-name" i]' },
    ], LAST_NAME);
 
    // Address autocomplete
    let addrEl = null;
    try {
      addrEl = await enterText(page, 'Address', [
        { type: 'css',         value: 'input[autocomplete="address-line1"]' },
        { type: 'placeholder', value: /address/i },
        { type: 'role',        value: 'combobox', opts: { name: /^address$/i } },
        { type: 'label',       value: /^address$/i },
        { type: 'css',         value: 'input[name="address1"]' },
        { type: 'css',         value: '#checkout_shipping_address_address1' },
        { type: 'css',         value: 'input[data-testid*="address" i]' },
        { type: 'css',         value: 'input[id*="address1" i]' },
        { type: 'css',         value: '[placeholder*="address" i]' },
      ], STREET);
    } catch { console.log('    ⚠ Address fill failed'); }
 
    await page.waitForTimeout(1_500);
    try {
      const suggestion = page.locator(
        '[role="option"], [role="listbox"] li, [data-prediction-id], [class*="suggestion"]'
      ).first();
      if (await suggestion.isVisible({ timeout: 5_000 }).catch(() => false)) {
        await suggestion.click({ force: true });
        console.log('    Suggestion accepted ✓');
        await page.waitForTimeout(1_000);
      } else if (addrEl) {
        await addrEl.press('Tab').catch(() => {});
      }
    } catch {
      if (addrEl) await addrEl.press('Tab').catch(() => {});
    }
 
    // Apt/Suite
    await enterText(page, 'Apt/Suite', [
      { type: 'css',         value: 'input[autocomplete="address-line2"]' },
      { type: 'placeholder', value: /apartment|suite|apt|unit/i },
      { type: 'role',        value: 'textbox', opts: { name: /apartment|suite|apt|unit/i } },
      { type: 'label',       value: /apartment|suite|apt/i },
      { type: 'css',         value: 'input[name="address2"]' },
      { type: 'css',         value: '#checkout_shipping_address_address2' },
      { type: 'css',         value: 'input[id*="address2" i]' },
    ], APT, { timeout: 5_000 }).catch(() => console.log('    Apt field absent'));
 
    // City
    const cityVal = await page.locator(
      'input[autocomplete="address-level2"], input[name="city"], #checkout_shipping_address_city, input[id*="city" i]'
    ).first().inputValue().catch(() => '');
    if (!cityVal.trim()) {
      await enterText(page, 'City', [
        { type: 'css',         value: 'input[autocomplete="address-level2"]' },
        { type: 'placeholder', value: /^city$/i },
        { type: 'role',        value: 'textbox', opts: { name: /^city$/i } },
        { type: 'css',         value: 'input[name="city"]' },
        { type: 'css',         value: '#checkout_shipping_address_city' },
        { type: 'css',         value: 'input[id*="city" i]' },
      ], CITY).catch(() => console.log('    City absent'));
    } else {
      console.log(`    City auto-filled: "${cityVal}" ✓`);
    }
 
    // State — covers select dropdowns and text inputs
    try {
      // Try a <select> first (most common for US state)
      const stateSelect = page.locator(
        'select[autocomplete="address-level1"], select[name="province"], ' +
        'select[name="state"], select[id*="province" i], select[id*="state" i], ' +
        '#checkout_shipping_address_province'
      ).first();
      if (await stateSelect.isVisible({ timeout: 3_000 }).catch(() => false)) {
        const sv = await stateSelect.inputValue().catch(() => '');
        if (!sv.trim()) {
          await stateSelect.selectOption({ label: STATE })
            .catch(async () => {
              await stateSelect.selectOption({ value: STATE }).catch(async () => {
                // Iterate options for partial label match
                const opts = await stateSelect.locator('option').all();
                for (const opt of opts) {
                  const txt = await opt.textContent().catch(() => '');
                  if (new RegExp(STATE, 'i').test(txt)) {
                    const val = await opt.getAttribute('value').catch(() => '') || txt.trim();
                    await stateSelect.selectOption({ value: val }).catch(() => {});
                    break;
                  }
                }
              });
            });
          console.log(`    State: "${STATE}" ✓`);
        } else {
          console.log(`    State auto-filled: "${sv}" ✓`);
        }
      } else {
        // Fallback: text combobox / input
        const sf = page.locator(
          'input[autocomplete="address-level1"], input[name="province"], ' +
          'input[name="state"], [role="combobox"][id*="province" i], ' +
          '[role="combobox"][id*="state" i]'
        ).first();
        if (await sf.isVisible({ timeout: 3_000 }).catch(() => false)) {
          const sv = await sf.inputValue().catch(() => '');
          if (!sv.trim()) {
            await sf.fill(STATE);
            // Pick first autocomplete suggestion if one appears
            await page.waitForTimeout(800);
            const opt = page.locator('[role="option"]').filter({ hasText: new RegExp(STATE, 'i') }).first();
            if (await opt.isVisible({ timeout: 2_000 }).catch(() => false)) {
              await opt.click({ force: true });
            }
            console.log(`    State (text input): "${STATE}" ✓`);
          } else {
            console.log(`    State auto-filled: "${sv}" ✓`);
          }
        } else {
          console.log('    State field absent');
        }
      }
    } catch { console.log('    State absent'); }
 
    // ZIP
    const zipVal = await page.locator(
      'input[autocomplete="postal-code"], input[name="zip"], ' +
      '#checkout_shipping_address_zip, input[id*="zip" i], input[id*="postal" i]'
    ).first().inputValue().catch(() => '');
    if (!zipVal.trim()) {
      await enterText(page, 'ZIP', [
        { type: 'css',         value: 'input[autocomplete="postal-code"]' },
        { type: 'placeholder', value: /zip|postal/i },
        { type: 'role',        value: 'textbox', opts: { name: /zip|postal/i } },
        { type: 'css',         value: 'input[name="zip"]' },
        { type: 'css',         value: '#checkout_shipping_address_zip' },
        { type: 'css',         value: 'input[id*="zip" i]' },
        { type: 'css',         value: 'input[id*="postal" i]' },
      ], ZIP).catch(() => console.log('    ZIP absent'));
    } else {
      console.log(`    ZIP auto-filled: "${zipVal}" ✓`);
    }
 
    // Phone
    await enterText(page, 'Phone', [
      { type: 'css',         value: 'input[autocomplete="tel"]' },
      { type: 'placeholder', value: /phone/i },
      { type: 'role',        value: 'textbox', opts: { name: /phone/i } },
      { type: 'label',       value: /phone/i },
      { type: 'css',         value: 'input[name="phone"]' },
      { type: 'css',         value: 'input[type="tel"]' },
      { type: 'css',         value: '#checkout_shipping_address_phone' },
      { type: 'css',         value: 'input[id*="phone" i]' },
    ], PHONE, { timeout: 6_000 }).catch(() => console.log('    Phone absent'));
 
    await screenshot(page, 'step18_shipping');
 
    // ── STEP 19: Payment ─────────────────────────────────────────────────────
    console.log('\n  [Payment] Filling iframes…');
    await page.locator('[class*="payment"], [id*="payment"], section:has(iframe)').first()
      .waitFor({ state: 'visible', timeout: 20_000 }).catch(() => {});
 
    await iframeFillByRole(page, 'Card Number',   'card number',   CARD_NUMBER);
    await iframeFillByRole(page, 'Expiry',        'expir',         CARD_EXPIRY);
    await iframeFillByRole(page, 'Security Code', 'security code', CARD_CVV);
    await iframeFillByRole(page, 'Name on Card',  'name on card',  NAME_ON_CARD);
 
    await page.waitForTimeout(3_000);
    await screenshot(page, 'step19_payment');
 
    // ── STEP 20: Pay Now ─────────────────────────────────────────────────────
    console.log('\nStep 20 — Pay now…');
    await clickElement(page, 'Pay now', [
      { type: 'role', value: 'button', opts: { name: /pay now/i } },
      { type: 'role', value: 'button', opts: { name: /complete order/i } },
      { type: 'role', value: 'button', opts: { name: /place order/i } },
      { type: 'text', value: /pay now/i },
      { type: 'css',  value: '#checkout-pay-button' },
      { type: 'css',  value: '[data-testid="pay-now-button"]' },
      { type: 'css',  value: 'button[type="submit"]' },
    ], { clickTimeout: 20_000 });
 
    // ── STEP 21: Confirmation URL ─────────────────────────────────────────────
    console.log('\nStep 21 — Wait for confirmation…');
    await page.waitForURL(/(thank_you|\/orders\/|confirmation|post_purchase)/, { timeout: 60_000 })
      .catch(() => console.log('    ⚠ URL pattern not matched'));
 
    await page.waitForLoadState('domcontentloaded', { timeout: 30_000 }).catch(() => {});
    console.log(`    Final URL: ${page.url()}`);
    await screenshot(page, 'step21_confirmation');
 
    // ── STEP 22: Assert ───────────────────────────────────────────────────────
    console.log('\nStep 22 — Assert confirmation…');
    let confirmEl = null;
    for (const loc of [
      page.locator('h1, h2').filter({ hasText: /thank you/i }).first(),
      page.getByText(/thank you/i).first(),
      page.getByText(/you.ve paid/i).first(),
      page.getByText(/order.*confirmed/i).first(),
      page.getByText(/confirmation\s*#/i).first(),
      page.getByText(/your order/i).first(),
      page.locator('[class*="confirmation"], [class*="thank-you"]').first(),
    ]) {
      if (await loc.isVisible({ timeout: 5_000 }).catch(() => false)) {
        confirmEl = loc;
        break;
      }
    }
 
    if (confirmEl) {
      await expect(confirmEl).toBeVisible({ timeout: 10_000 });
      const text = await confirmEl.textContent().catch(() => '');
      console.log(`    ✅ "${text?.trim()}"`);
    } else {
      await screenshot(page, 'FAIL_confirmation');
      throw new Error('Order confirmation not found on page');
    }
 
    const orderNum = await page.locator('[class*="order-number"], [data-order-id]')
      .or(page.getByText(/#\d{4,}/)).first().textContent({ timeout: 4_000 }).catch(() => '');
    if (orderNum) console.log(`    Order: "${orderNum.trim()}"`);
 
    console.log('\n══════════════════════════════════════════════════════════════');
    console.log(' TC-LOGIN-01 PASSED ✓');
    console.log('══════════════════════════════════════════════════════════════\n');
  });
 
});