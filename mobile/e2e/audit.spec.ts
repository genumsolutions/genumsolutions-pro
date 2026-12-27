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

  test("capture the Smart Home deck (portrait + landscape)", async ({ page }) => {
    await page.goto("/");
    await expect(vis(page, "Menu")).toBeVisible({ timeout: 30_000 });
    await vis(page, "Menu").click();
    await vis(page, "Control Panel").click();
    await page.waitForTimeout(1000);

    const smartHome = page
      .getByText("Smart Home", { exact: true })
      .filter({ visible: true })
      .first();
    await expect(smartHome).toBeVisible();
    await smartHome.click();
    await page.waitForTimeout(500);
    await capture(page, "control-panel-smarthome");

    const open = page
      .getByText(/Open Relay & sensor deck/)
      .filter({ visible: true })
      .first();
    await expect(open).toBeVisible();
    await open.click();
    await page.waitForTimeout(1500);
    await capture(page, "deck-smarthome-portrait");

    // The deck runs in landscape on a phone: capture that shape too.
    await page.setViewportSize({ width: 844, height: 390 });
    await page.waitForTimeout(800);
    await capture(page, "deck-smarthome-landscape");

    // The card is shorter than the deck in landscape, so the deck body must
    // scroll: find the scrollable ancestor of a slider tile and scroll it to
    // the last row, then capture the bottom.
    const slider = page.locator('[data-testid="deck-slider-light-level"]').first();
    const scrollInfo = await slider.evaluate((el) => {
      let n: HTMLElement | null = el.parentElement;
      while (n) {
        const style = getComputedStyle(n);
        if (
          /(auto|scroll)/.test(style.overflowY) &&
          n.scrollHeight > n.clientHeight + 1
        ) {
          n.scrollTop = n.scrollHeight;
          return {
            scrollable: true,
            scrollHeight: n.scrollHeight,
            clientHeight: n.clientHeight,
            scrollTop: n.scrollTop,
          };
        }
        n = n.parentElement;
      }
      return { scrollable: false };
    });
    test.info().annotations.push({
      type: "deck scroll",
      description: JSON.stringify(scrollInfo),
    });
    expect(scrollInfo.scrollable).toBe(true);
    await page.waitForTimeout(400);
    await capture(page, "deck-smarthome-landscape-bottom");
  });
});
