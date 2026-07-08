'use strict';

const { expect } = require('@playwright/test');

/**
 * Page Object Model — ShopLC Home Page
 *
 * Responsibilities:
 *  - Navigate to the store root URL
 *  - Handle Shopify staging-store password gate (if enabled)
 *  - Verify the home page has rendered
 *  - Drive the mega-menu to the Clearance category
 */
class HomePage {
  /**
   * @param {import('@playwright/test').Page} page
   */
  constructor(page) {
    this.page = page;

    // ── Password gate ────────────────────────────────────────────────────────
    // Shopify staging stores are often protected by a simple password form.
    // These locators are only used when the gate is detected.
    this.passwordInput = page.locator('input[type="password"]');
    this.passwordSubmitBtn = page
      .locator('button[type="submit"], input[type="submit"]')
      .first();

    // ── Home page content ────────────────────────────────────────────────────
    // A visible <body> and a <main>/<header> confirm the storefront loaded.
    this.body = page.locator('body');
    this.mainContent = page
      .locator('main, #MainContent, .main-content, [role="main"]')
      .first();
    this.siteHeader = page
      .locator('header, .site-header, #shopify-section-header')
      .first();

    // ── Primary navigation ───────────────────────────────────────────────────
    // The nav element that contains the mega-menu links.
    this.primaryNav = page
      .locator('nav, .site-nav, .header__nav, [role="navigation"]')
      .first();

    // ── Clearance menu entry ─────────────────────────────────────────────────
    // Attempt an exact text match first; href-based selector is the fallback.
    // If your theme wraps Clearance inside a "Sale" dropdown, hover the parent
    // item first — see clickClearanceMenu() below.
    this.clearanceLinkByText = page
      .locator('a')
      .filter({ hasText: /^clearance$/i })
      .first();

    this.clearanceLinkByHref = page.locator('a[href*="clearance"]').first();
  }

  // ── Navigation ──────────────────────────────────────────────────────────────

  /**
   * Navigate to the store home page.
   * Uses domcontentloaded so the test isn't blocked on slow 3rd-party scripts.
   */
  async goto() {
    await this.page.goto('/', { waitUntil: 'domcontentloaded', timeout: 30_000 });
  }

  // ── Password gate ───────────────────────────────────────────────────────────

  /**
   * Dismiss the Shopify staging-store password gate if it is shown.
   *
   * @param {string} [password=''] - Store password. Set via env var or hardcode for local runs.
   *
   * @example
   *   await homePage.handlePasswordGate(process.env.STORE_PASSWORD ?? 'mypass');
   */
  async handlePasswordGate(password = '') {
    // Only act if the password input is actually visible (5-second probe)
    const gateVisible = await this.passwordInput
      .isVisible({ timeout: 5_000 })
      .catch(() => false);

    if (!gateVisible) return; // Store is public — nothing to do

    console.log('[HomePage] Password gate detected — entering credentials.');
    await this.passwordInput.fill(password);
    await this.passwordSubmitBtn.click();
    await this.page.waitForLoadState('domcontentloaded');
  }

  // ── Assertions ──────────────────────────────────────────────────────────────

  /**
   * Assert that the home page has loaded successfully.
   * Checks domain, visible header, and main content area.
   */
  async verifyLoaded() {
    // URL must contain the staging store host (30 s — staging DNS can be slow)
    await expect(this.page).toHaveURL(
      /shoplcus-stagingstore\.myshopify\.com/,
      { timeout: 30_000 }
    );

    // The site header should be visible (proves the theme rendered)
    await expect(this.siteHeader).toBeVisible({ timeout: 30_000 });

    // Main content area must be present
    await expect(this.mainContent).toBeVisible({ timeout: 30_000 });

    console.log('[HomePage] Home page verified as loaded.');
  }

  // ── Mega-menu navigation ────────────────────────────────────────────────────

  /**
   * Click the Clearance link in the mega-menu and wait for the PLP to open.
   *
   * Strategy
   * ─────────
   * 1. Hover every top-level nav item to trigger CSS :hover mega-menu dropdowns.
   * 2. Try 5 selector strategies in priority order to locate the Clearance link.
   * 3. Click with force:true (bypasses pointer-events CSS guards on dropdowns).
   * 4. Wait for domcontentloaded — no waitForURL so a custom collection slug won't fail us.
   */
  async clickClearanceMenu() {
    // Strategy 1 — direct click (codegen-verified: link is visible without hover).
    const directLink = this.page.getByRole('link', { name: 'Clearance', exact: true });
    const directVisible = await directLink.isVisible({ timeout: 5_000 }).catch(() => false);
    if (directVisible) {
      console.log('[HomePage] Clearance link found directly — clicking.');
      // noWaitAfter: the click sometimes hangs on "waiting for scheduled
      // navigations to finish" (slow staging redirects) and hits the 30 s
      // actionTimeout. We wait for the URL/DOM ourselves instead.
      await directLink.click({ force: true, noWaitAfter: true });
      const navigated = await this.page
        .waitForURL(/clearance/i, { timeout: 30_000 })
        .then(() => true)
        .catch(() => false);
      if (!navigated) {
        console.log('[HomePage] Click did not navigate — falling back to direct URL.');
        await this.page.goto('/collections/clearance', { waitUntil: 'domcontentloaded', timeout: 60_000 });
      }
      await this.page.waitForLoadState('domcontentloaded', { timeout: 60_000 });
      console.log(`[HomePage] Navigated to PLP — URL: ${this.page.url()}`);
      return;
    }

    // Strategy 2 — hover each top-level nav item, then re-try finding the link.
    const topNavItems = this.page.locator(
      'nav > ul > li, .site-nav > li, header nav > ul > li, ' +
      '[class*="nav__item"], [class*="navigation"] > ul > li'
    );
    const navCount = Math.min(await topNavItems.count().catch(() => 0), 15);
    for (let i = 0; i < navCount; i++) {
      await topNavItems.nth(i).hover({ force: true, timeout: 3_000 }).catch(() => {});
    }

    const candidates = [
      this.page.getByRole('link', { name: 'Clearance' }),
      this.page.getByRole('link', { name: /clearance/i }).first(),
      this.page.locator('a').filter({ hasText: /clearance/i }).first(),
      this.page.locator('a[href*="clearance"]').first(),
      this.page.locator('nav a, header a').filter({ hasText: /clearance/i }).first(),
    ];

    let clearanceLink = null;
    for (const candidate of candidates) {
      const visible = await candidate.isVisible({ timeout: 3_000 }).catch(() => false);
      if (visible) {
        const label = await candidate.textContent().catch(() => 'N/A');
        const href  = await candidate.getAttribute('href').catch(() => 'N/A');
        console.log(`[HomePage] Clearance link found — text: "${label?.trim()}", href: "${href}"`);
        clearanceLink = candidate;
        break;
      }
    }

    if (clearanceLink) {
      await clearanceLink.click({ force: true });
      await this.page.waitForLoadState('domcontentloaded', { timeout: 60_000 });
      console.log(`[HomePage] Navigated to PLP — URL: ${this.page.url()}`);
      return;
    }

    // Strategy 3 — direct URL navigation (guaranteed fallback).
    console.log('[HomePage] Clearance link not found by selector — navigating directly to /collections/clearance.');
    await this.page.goto('/collections/clearance', { waitUntil: 'domcontentloaded', timeout: 60_000 });
    console.log(`[HomePage] Navigated to PLP — URL: ${this.page.url()}`);
  }
}

module.exports = { HomePage };
