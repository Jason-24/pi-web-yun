// Exercise the browser preference through General, with no live session or settings writes.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { settingsWorkspace, replyToWorkspace } from "./settings-workspace-fixture.mjs";
import { openSettings, closeSettings } from "./settings.mjs";

const base = process.env.E2E_BASE_URL || "http://127.0.0.1:30141";
const artifacts = resolve("test-results/glass");
mkdirSync(artifacts, { recursive: true });

async function checkSelectedRow(page) {
  const row = page.locator("#session-sidebar .session-tree-session.is-selected");
  const fill = () => row.evaluate(el => getComputedStyle(el).backgroundImage);
  const selected = await fill();
  assert.match(selected, /gradient/);
  await row.locator(".session-tree-more-action").click();
  await page.getByRole("menuitem", { name: /^Rename/ }).click();
  await row.getByRole("textbox").waitFor();
  assert.equal(await fill(), "none");
  assert.equal(await row.evaluate(el => getComputedStyle(el).boxShadow), "none");
  await page.keyboard.press("Escape");
  assert.equal(await fill(), selected);
  await row.locator(".session-tree-more-action").click();
  await page.getByRole("menuitem", { name: /^Delete…/ }).click();
  const cancel = row.getByRole("button", { name: "Cancel", exact: true });
  await cancel.waitFor();
  assert.equal(await fill(), "none");
  assert.match(await row.evaluate(el => getComputedStyle(el).boxShadow), /inset/, "the confirmation keeps its warning border");
  await cancel.click();
  assert.equal(await fill(), selected);
}

async function checkLooseleafContrast(page) {
  const ratios = await page.locator(".workspace-main").evaluate(main => {
    const style = getComputedStyle(main);
    const ctx = document.createElement("canvas").getContext("2d");
    const luminance = (...layers) => {
      for (const color of layers) {
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, 1, 1);
      }
      const [r, g, b] = Array.from(ctx.getImageData(0, 0, 1, 1).data, byte => {
        const v = byte / 255;
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    // Test the full blue wash under the workspace, without relying on the
    // lighter center of the radial gradient or a particular window size.
    const background = luminance(style.getPropertyValue("--glass-depth"), style.backgroundColor);
    return ["warning", "danger", "success"].map(name => {
      const foreground = luminance(style.getPropertyValue("--" + name));
      return [name, (background + 0.05) / (foreground + 0.05)];
    });
  });
  for (const [name, ratio] of ratios) assert.ok(ratio >= 4.5, `${name} over blue glass: ${ratio.toFixed(2)}:1`);
}

const browser = await chromium.launch({ channel: process.env.E2E_BROWSER_CHANNEL || undefined });
try {
  for (const width of [1120, 390, 320]) {
    const { context, page, session, errors, writes } = await settingsWorkspace(browser, width);
    await context.route("**/api/**", route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (path === "/api/subagents/profiles") return route.fulfill({ json: { profiles: [] } });
      if (path === "/api/subagents/settings") return route.fulfill({ json: { enabled: true, maxConcurrent: 4 } });
      return replyToWorkspace(path, request, json => {
        if (json.thinkingLevels) json.thinkingLevels["fixture:base"] = ["off", "low", "high", "max"];
        return route.fulfill({ json });
      });
    });
    const capture = name => page.screenshot({ path: resolve(artifacts, name + "-" + width + ".png") });
    const toggle = page.getByRole("switch", { name: "Glass effect" });
    const input = page.locator(".chat-input-textarea");
    const material = () => page.locator(".workspace-shell").evaluate(el =>
      [el, el.querySelector(".chat-composer-card")].map(node => getComputedStyle(node).backgroundImage));
    const hasGlass = () => page.locator("html").evaluate(el => el.hasAttribute("data-glass"));
    const sidebar = page.locator("#session-sidebar");
    const peek = page.locator("[data-sidebar-peek]");
    const sidebarFilter = () => sidebar.evaluate(el => getComputedStyle(el).backdropFilter);
    const previewSidebar = async enabled => {
      const workspace = page.locator(".workspace-conversation");
      const bounds = await workspace.boundingBox();
      await page.locator(".workbench-home-button").hover();
      await peek.waitFor();
      assert.equal(await sidebarFilter() !== "none", enabled);
      assert.equal(await peek.evaluate(el => getComputedStyle(el).backgroundImage !== "none"), enabled);
      assert.deepEqual(await workspace.boundingBox(), bounds, "the preview floats without moving the current page");
      await page.mouse.move(width - 40, 300);
      await peek.waitFor({ state: "detached" });
      assert.equal(await sidebarFilter(), "none");
    };
    const settingsMaterial = () => page.locator(".settings-dialog-backdrop.is-embedded").evaluate(host => {
      const image = selector => getComputedStyle(host.querySelector(selector)).backgroundImage;
      const layers = [host, host.querySelector(".settings-dialog-surface"), host.querySelector(".settings-general")];
      return {
        backgrounds: layers.map(node => getComputedStyle(node).backgroundColor),
        navigation: image(".settings-dialog-header"),
        content: image(".settings-dialog-main"),
        group: image(".settings-general-section"),
      };
    });
    try {
      await page.goto(base + "/?session=" + session.id, { waitUntil: "domcontentloaded", timeout: 120000 });
      await input.fill("Draft");
      await page.waitForFunction(() => !!window.idleAgentHolder);
      const original = await material();
      assert.equal(await hasGlass(), false);
      const general = await openSettings(page);
      if (width === 1120) await previewSidebar(false);
      const swatches = () => general.locator(".settings-theme-fill").evaluateAll(nodes =>
        nodes.map(node => getComputedStyle(node).backgroundColor));
      const palette = await swatches();
      const plain = await settingsMaterial();
      assert.equal(await toggle.isChecked(), false);
      await toggle.click();
      assert.equal(await hasGlass(), true);
      const glass = await settingsMaterial();
      assert.ok(glass.backgrounds.every(value => value === "rgba(0, 0, 0, 0)"), "the settings layers expose the workspace");
      for (const key of ["navigation", "content", "group"]) assert.match(glass[key], /gradient/);
      assert.deepEqual(await swatches(), palette, "palette previews retain their real colors");
      await general.getByRole("button", { name: "All themes" }).click();
      await capture("settings");
      await toggle.click();
      assert.deepEqual(await settingsMaterial(), plain, "disabling glass restores settings immediately");
      await toggle.click();
      if (width === 1120) {
        await general.locator('[data-section="agents"]').click();
        const config = general.locator(".config-panel-surface:visible");
        await config.locator(".agents-feature-setting").waitFor();
        assert.equal(await config.evaluate(el => getComputedStyle(el).backgroundColor), "rgba(0, 0, 0, 0)");
        await previewSidebar(true);
        await general.locator('[data-section="general"]').click();
      }
      assert.equal(await page.evaluate(() => localStorage.getItem("pi-theme")), "light");
      await closeSettings(page);
      assert.equal(await input.inputValue(), "Draft");
      const enabled = await material();
      enabled.forEach((value, i) => assert.notEqual(value, original[i]));
      await capture("light");
      await page.reload({ waitUntil: "domcontentloaded" });
      await input.waitFor();
      assert.equal(await hasGlass(), true);
      assert.deepEqual(await material(), enabled);
      if (width === 1120) {
        const media = await context.newCDPSession(page);
        await media.send("Emulation.setEmulatedMedia", {
          features: [{ name: "prefers-reduced-transparency", value: "reduce" }],
        });
        assert.deepEqual(await material(), original, "the system can suppress transparency without losing the preference");
        await media.send("Emulation.setEmulatedMedia", { features: [] });
        assert.deepEqual(await material(), enabled);
        await media.detach();
      }
      await page.locator(".composer-model-trigger").click();
      const card = page.locator(".model-reasoning-card");
      await card.waitFor();
      assert.equal(await card.locator(".model-reasoning-choice").count(), 4);
      assert.match(await card.evaluate(el => getComputedStyle(el).backdropFilter), /blur/);
      await capture("menu");
      await card.locator(".model-selector > button").click();
      const list = card.getByRole("listbox");
      await list.waitFor();
      assert.ok(await list.evaluate(el => {
        const r = el.getBoundingClientRect();
        return r.x >= 0 && r.y >= 0 && r.right <= innerWidth && r.bottom <= innerHeight &&
          el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      }), "the model menu stays visible and clickable outside the glass card");
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      await card.waitFor({ state: "hidden" });
      const settings = await openSettings(page);
      assert.equal(await toggle.isChecked(), true);
      assert.ok(await settings.locator(".settings-general").evaluate(el => el.scrollWidth <= el.clientWidth));
      await settings.getByRole("radio", { name: "Dark", exact: true }).locator("..").click();
      assert.equal(await hasGlass(), true);
      await closeSettings(page);
      await input.waitFor();
      await capture("dark");
      if (width === 1120) {
        assert.equal(await sidebarFilter(), "none", "the docked sidebar needs no live blur");
        await checkSelectedRow(page);
        const appearance = await openSettings(page);
        await page.locator(".workbench-home-button").hover();
        await peek.locator(".sidebar-brand").click();
        const menu = page.locator(".sidebar-menu");
        await menu.waitFor();
        assert.match(await menu.evaluate(el => getComputedStyle(el).backdropFilter), /blur/);
        await capture("sidebar-menu");
        await page.keyboard.press("Escape");
        await menu.waitFor({ state: "detached" });
        await page.keyboard.press("Escape");
        await peek.waitFor({ state: "detached" });
        await appearance.getByRole("button", { name: "All themes" }).click();
        await appearance.getByRole("radio", { name: "Looseleaf", exact: true }).locator("..").click();
        await closeSettings(page);
        await page.waitForFunction(() => getComputedStyle(document.querySelector(".chat-content")).backgroundImage.includes("radial-gradient"));
        assert.equal(await hasGlass(), true);
        await checkLooseleafContrast(page);
        const composer = page.locator(".chat-composer-card");
        const composerSurface = () => composer.evaluate(el => {
          const style = getComputedStyle(el);
          const ctx = document.createElement("canvas").getContext("2d");
          ctx.fillStyle = style.backgroundColor;
          ctx.fillRect(0, 0, 1, 1);
          return {
            shadow: style.boxShadow,
            alpha: ctx.getImageData(0, 0, 1, 1).data[3],
          };
        });
        assert.match(await composer.evaluate(el => getComputedStyle(el).backgroundImage), /gradient/);
        await input.blur();
        const blurred = await composerSurface();
        assert.ok(blurred.shadow.includes("inset") && blurred.shadow.includes("2px 2px 0px"), "the notebook outline keeps the glass rim");
        assert.ok(blurred.alpha > 0 && blurred.alpha < 255, "the notebook composer stays translucent");
        await input.focus();
        const focused = await composerSurface();
        assert.notEqual(focused.shadow, blurred.shadow, "focus changes the notebook outline");
        assert.ok(focused.shadow.includes("inset") && focused.shadow.includes("2px 2px 0px"), "the focus outline keeps the glass rim");
        await capture("looseleaf");
        await checkSelectedRow(page);
        await openSettings(page);
        const selection = appearance.locator('.settings-section-tab[aria-current="page"]');
        const selectionFill = () => selection.evaluate(el => getComputedStyle(el).backgroundImage);
        assert.match(await selectionFill(), /gradient/);
        const looseleafGeneral = await appearance.locator(".settings-general").evaluate(el => {
          const style = getComputedStyle(el);
          return { backgroundColor: style.backgroundColor, backgroundImage: style.backgroundImage };
        });
        assert.equal(looseleafGeneral.backgroundColor, "rgba(0, 0, 0, 0)", "Looseleaf settings expose the glass workspace");
        assert.match(looseleafGeneral.backgroundImage, /radial-gradient/, "Looseleaf settings keep the paper dot pattern");
        await toggle.click();
        assert.equal(await selectionFill(), "none", "turning off glass restores the plain marker fill");
        await toggle.click();
        await appearance.getByRole("radio", { name: "Dark", exact: true }).locator("..").click();
        await closeSettings(page);
      } else {
        await page.getByRole("button", { name: "Show sidebar", exact: true }).click();
        await page.locator("#session-sidebar.sidebar-open").waitFor();
        assert.match(await sidebarFilter(), /blur/);
        await capture("sidebar-drawer");
      }
      await openSettings(page);
      await toggle.click();
      await closeSettings(page);
      await page.reload({ waitUntil: "domcontentloaded" });
      await input.waitFor();
      assert.equal(await hasGlass(), false);
      assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
      assert.deepEqual(await material(), original);
      assert.deepEqual(errors, []);
      assert.equal(writes.some(({ path }) => path.includes("settings") || path.includes("models/default")), false);
      console.log("Glass on/off, draft, model picker, palette and reload passed at", width);
    } catch (error) {
      await capture("failure");
      throw error;
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
