// Isolated browser fixtures: no real sessions, model runs or settings writes.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { collaborationFixture } from "./collaboration-fixture.mjs";

const base = process.env.E2E_URL || "http://127.0.0.1:30141";
const artifacts = resolve("test-results/subagent-list");
await mkdir(artifacts, { recursive: true });
const browser = await chromium.launch({ headless: true, channel: process.env.E2E_BROWSER_CHANNEL || (process.platform === "win32" ? "msedge" : undefined) });
const { page, fixture, root, child, detailReads, commands, errors } = await collaborationFixture(browser);

fixture.sessions = [...fixture.sessions, child('beige', 'completed', 'Beige details'), child('gray', 'completed', 'Gray images'), child('setup', 'completed', 'Project setup')];
const openList = async () => {
  await page.getByRole('button', { name: '会话概览', exact: true }).click();
  await page.getByRole('dialog', { name: '会话概览', exact: true }).locator('[data-subagent-summary] button').click();
  const list = page.locator('#file-panel [data-subagent-list]');
  await list.waitFor();
  return list;
};
try {
  for (const [width, theme] of [[1440, 'light'], [1440, 'dark'], [390, 'light'], [320, 'light']]) {
    await page.setViewportSize({ width, height: 960 });
    await page.goto(base + '/?session=' + root.id, { waitUntil: 'domcontentloaded' });
    await page.evaluate(theme => { document.documentElement.dataset.theme = theme; document.documentElement.classList.toggle('dark', theme === 'dark'); }, theme);
    const mainComposer = page.locator('.workspace-conversation textarea.chat-input-textarea:visible').first();
    await mainComposer.fill('主聊天草稿保留');
    const readsBefore = detailReads.length;
    let list = await openList();
    assert.equal(detailReads.length, readsBefore, 'Listing never opens child histories');
    assert.equal(await list.locator('[data-subagent-id]').count(), 6, 'Only children');
    assert.match(await list.innerText(), /已开启 · 2/);
    assert.match(await list.innerText(), /已完成 · 3/);
    assert.match(await list.innerText(), /失败 · 1/);
    assert.equal(await page.getByRole('dialog').count(), 0, 'List is docked, not a floating dialog');
    const listTab = page.locator('#file-panel').getByRole('tab', { name: '子智能体', exact: true });
    assert.equal(await listTab.getAttribute('aria-selected'), 'true');
    if (width === 1440) {
      await page.waitForFunction(() => {
        const main = document.querySelector('.workspace-conversation').getBoundingClientRect();
        const dock = document.querySelector('#file-panel').getBoundingClientRect();
        return main.width > 200 && dock.width > 200 && main.right <= dock.left + 2;
      });
    }
    assert.equal(await page.locator('[data-workspace-page="agents"]').count(), 0);
    const box = await list.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= width + 1 && box.y >= 0 && box.y + box.height <= 961);
    assert.equal(await list.evaluate(el => el.scrollWidth <= el.clientWidth), true);
    await page.screenshot({ path: resolve(artifacts, 'list-' + width + '-' + theme + '.png'), animations: 'disabled' });
    if (width === 1440 && theme === 'light') await list.screenshot({ path: resolve(artifacts, 'list-detail.png'), animations: 'disabled' });
    await list.locator('[data-subagent-id="beige"]').click();
    await list.waitFor({ state: 'detached' });
    const dock = page.locator('#file-panel');
    await dock.getByRole('tab', { name: /Beige details/ }).waitFor();
    await dock.locator('textarea.chat-input-textarea:visible').waitFor();
    assert.equal(new URL(page.url()).searchParams.get('session'), root.id);
    assert.equal(await mainComposer.inputValue(), '主聊天草稿保留');
    assert.equal(await dock.getByRole('tab', { name: /Beige details/ }).count(), 1);
    if (width === 1440) {
      await dock.getByRole('tab', { name: '子智能体', exact: true }).click();
      await list.waitFor();
      await list.locator('[data-subagent-id="beige"]').click();
      await page.screenshot({ path: resolve(artifacts, 'side-chat-' + theme + '.png'), animations: 'disabled' });
      list = await openList();
      await list.locator('[data-subagent-id="beige"]').click();
      assert.equal(await dock.getByRole('tab', { name: /Beige details/ }).count(), 1);
    }
  }
  fixture.sessions = [root, ...Array.from({ length: 45 }, (_, i) => child('long-' + i, 'completed', 'Long task ' + i))];
  await page.goto(base + '/?session=' + root.id, { waitUntil: 'domcontentloaded' });
  const longList = await openList();
  await longList.getByText('没有已开启的子智能体', { exact: true }).waitFor();
  assert.equal(await longList.locator('[data-subagent-id]').count(), 45);
  assert.ok(await longList.evaluate(el => el.scrollHeight > el.clientHeight), 'Long lists scroll inside the dock');
  await longList.locator('[data-subagent-id="long-44"]').click();
  await page.locator('#file-panel').getByRole('tab', { name: /Long task 44/ }).waitFor();
  await page.locator('.file-panel-close-button').click();
  const reopenedList = await openList();
  await reopenedList.getByRole('button', { name: '会话协作', exact: true }).click();
  await page.locator('[data-workspace-page="agents"]').getByRole('heading', { name: '会话协作', exact: true }).waitFor();
  assert.equal(commands.includes('prompt'), false);
  assert.equal(commands.includes('abort'), false);
  assert.deepEqual(errors, []);
  console.log('PASS: summary to list to right-panel chat; preserved main URL/draft, docked layout and tab switching, one tab per child, long lists, desktop/dark/390/320px');
} catch (error) {
  await page.screenshot({ path: resolve(artifacts, 'failure.png') });
  throw error;
} finally { await browser.close(); }
