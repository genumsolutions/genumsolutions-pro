// =====================================================================
// e2e/audit.spec.ts — visual audit capture.
//
// Clears the audit screenshot folder and recaptures every screen reachable
// from the Menu (plus the bottom-tab roots). Run after a web build:
//   npx expo export --platform web && npx playwright test e2e/audit.spec.ts
//
// Screens that need auth / a connected car / params are listed in
// organize/audit/README.md and are captured only when reachable.
// =====================================================================
import { expect, test, type Page } from "@playwright/test";
import { rmSync, mkdirSync } from "node:fs";

// Relative to the mobile app dir (the cwd Playwright runs in), so the audit
// images land in the workspace audit folder (E:/Project/organize/audit/screenshots).
const SHOTS = "../../organize/audit/screenshots";

function clearShots() {
  try {
    rmSync(SHOTS, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
  mkdirSync(SHOTS, { recursive: true });
}

async function capture(page: Page, name: string) {
  await page.screenshot({
    path: `${SHOTS}/${name}.png`,
    fullPage: true,
  });
}

function vis(page: Page, text: string) {
  return page.getByText(text, { exact: true }).filter({ visible: true }).first();
}

test.describe("Visual audit", () => {
  test.beforeAll(() => clearShots());

  test("capture all reachable screens", async ({ page }) => {
    await page.goto("/");
    await expect(vis(page, "Menu")).toBeVisible({ timeout: 30_000 });
    await capture(page, "home");

    // Bottom tabs
    for (const tab of ["Shop", "Cart", "Menu"]) {
      const t = vis(page, tab);
      if (await t.isVisible().catch(() => false)) {
        await t.click();
        await page.waitForTimeout(500);
        await capture(page, `tab-${tab.toLowerCase()}`);
      }
    }

    // Menu destinations
    await page.goto("/");
    const menu = vis(page, "Menu");
    await menu.click();
    const labels = [
      "Services",
      "Projects",
      "Journal",
      "Learning",
      "Open Tools",
      "Control Panel",
      "About",
      "Contact",
      "Privacy Policy",
      "Terms of Service",
      "App Updates",
      "User preferences",
      "Admin dashboard",
    ];
    for (const label of labels) {
      await page.goto("/");
      const m = vis(page, "Menu");
      await m.click();
      const link = page.getByText(label, { exact: true }).filter({ visible: true }).first();
      if (await link.isVisible().catch(() => false)) {
        await link.click();
        await page.waitForTimeout(1000);
        await capture(page, `screen-${label.toLowerCase().replace(/\s+/g, "-")}`);
      }
    }
  });
});
