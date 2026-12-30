import assert from "node:assert/strict";
import { inContext } from "./check-runner.mjs";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { showSidebarFiles, showSidebarSessions } from "./sidebar.mjs";

// Exercise the rendered PI-YUN menu and both explicit folder-pick paths.
// Reducer tests alone cannot catch an upstream sync dropping their wiring.
export async function checkProjectRemoval({ browser, base, artifacts, fixture, api, post }) {
  const initialSessions = (await api("/api/sessions")).sessions;
  const session = initialSessions.find((entry) => entry.id === fixture.id);
  assert.ok(session?.projectKey);
  const empty = await post("/api/cwd/validate", { cwd: fixture.empty });
  const projects = [
    { key: session.projectKey, root: session.projectRoot },
    { key: empty.projectKey, root: empty.projectRoot },
  ];
  const initialState = (await api("/api/sessions/ui-state")).state;
  // Initialize the fixture's SDK session before taking the byte snapshot:
  // its first startup may record the initial thinking level independently
  // of any sidebar action. This does not send a prompt or call a model.
  await post(`/api/agent/${fixture.id}`, { type: "get_state" });
  const transcript = readFileSync(session.path, "utf8");
  const note = readFileSync(fixture.note, "utf8");
  const expectedIds = initialSessions.map((entry) => entry.id).sort();

  try {
    for (const mobile of [false, true]) {
      for (const project of projects) {
        await post("/api/sessions/ui-state", { action: "pin-project", projectKey: project.key, root: project.root, pinned: true });
      }
      const context = await browser.newContext({
        viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 },
        locale: "en-US", hasTouch: mobile, isMobile: mobile,
      });
      const errors = [];
      const forbidden = [];
      const forbiddenCommands = new Set(["prompt", "steer", "follow_up", "fork", "fork_branch", "clone", "new_session", "abort", "abort_bash"]);
      context.on("request", (request) => {
        const { pathname } = new URL(request.url());
        if (!request.url().startsWith(base) || request.method() === "GET") return;
        if (pathname === "/api/agent/new" || (/^\/api\/agent\/[^/]+$/.test(pathname) && forbiddenCommands.has(request.postDataJSON()?.type)) || pathname === "/api/terminal" || (pathname.startsWith("/api/sessions/") && pathname !== "/api/sessions/ui-state" && pathname !== "/api/sessions/stats")) {
          forbidden.push(`${request.method()} ${pathname}`);
        }
      });
      const page = await context.newPage();
      page.setDefaultTimeout(30_000);
      page.on("pageerror", (error) => errors.push(error.message));
      const group = (key) => page.locator(`[data-row-key=${JSON.stringify(`group:${key}`)}]`);
      const showSessions = async () => {
        const show = page.getByRole("button", { name: "Show sidebar", exact: true });
        if (await show.isVisible()) await show.click();
        await showSidebarSessions(page);
        await page.locator("#session-sidebar-panel-sessions .session-tree-scroll").evaluate((element) => element.scrollTo(0, 0));
      };
      const showRecents = async () => {
        await showSessions();
        const scroller = page.locator("#session-sidebar-panel-sessions .session-tree-scroll");
        const heading = page.locator('[data-row-key="section-recents"]');
        // Touch rows are taller than desktop rows, so Recents sits below the virtualized viewport at scrollTop = 0.
        await scroller.evaluate((element) => element.scrollTo(0, element.scrollHeight));
        await heading.waitFor();
        await heading.evaluate((element) => element.scrollIntoView({ block: "start" }));
        await page.locator('#session-sidebar-panel-sessions [data-row-key^="recent:"]').first().waitFor();
      };
      const waitForWrite = (action, key) => page.waitForResponse((response) => {
        const request = response.request();
        return new URL(response.url()).pathname === "/api/sessions/ui-state"
          && request.method() === "POST" && request.postDataJSON()?.action === action
          && request.postDataJSON()?.projectKey === key;
      });
      const remove = async (key) => {
        await showSessions();
        await group(key).hover();
        await group(key).locator("button[aria-haspopup='menu']").click();
        const entry = page.getByRole("menuitem", { name: "Remove from list", exact: true });
        await entry.waitFor();
        assert.equal(await entry.getAttribute("aria-disabled"), null, "projects with history and empty projects can both be removed");
        const [response] = await Promise.all([
          waitForWrite("remove-project", key),
          mobile ? entry.click() : entry.focus().then(() => page.keyboard.press("Enter")),
        ]);
        assert.equal(response.status(), 200);
        const { state } = await response.json();
        assert.equal(typeof state.removedProjects[key], "number");
        assert.equal(state.projects[key], undefined);
        await group(key).waitFor({ state: "detached" });
        await page.waitForFunction(() => Boolean(document.activeElement?.closest(".session-sidebar")));
        const removedSessions = initialSessions.filter((entry) => entry.projectKey === key);
        if (removedSessions.length > 0) {
          await showRecents();
          for (const entry of removedSessions) {
            await page.locator(`[data-row-key=${JSON.stringify(`recent:${entry.id}`)}]`).waitFor({ state: "detached" });
          }
        }
      };
      const openFilesProjectMenu = async () => {
        await showSidebarFiles(page);
        await page.locator("#session-sidebar-panel-files .project-picker-button.is-project").click();
        await page.getByRole("menu").waitFor();
      };

      await inContext(context, artifacts, async () => {
        await page.goto(`${base}/?session=${fixture.id}`, { waitUntil: "domcontentloaded" });
        await page.getByText("E2E linked-worktree answer", { exact: true }).waitFor();
        const input = page.locator("textarea.chat-input-textarea");
        await input.fill("Keep the draft when removing its project");
        const url = page.url();
        const sourceCwd = await page.locator(".sidebar-new-button").getAttribute("title");
        await remove(session.projectKey);
        assert.equal(page.url(), url);
        assert.equal(await input.inputValue(), "Keep the draft when removing its project");
        const state = (await api("/api/sessions/ui-state")).state;
        assert.deepEqual(state.sessions, initialState.sessions, "removal never changes session pins or archive flags");

        await page.reload({ waitUntil: "domcontentloaded" });
        await page.getByText("E2E linked-worktree answer", { exact: true }).waitFor();
        await showSessions();
        assert.equal(await group(session.projectKey).count(), 0, "a reload with the session still selected does not resurrect its project");
        await showRecents();
        assert.equal(await page.locator(`[data-row-key=${JSON.stringify(`recent:${fixture.id}`)}]`).count(), 0, "its recent shortcut stays hidden after reload too");

        // A second page's Home reads the same visibility state without losing
        // the underlying catalog. A later explicit reopen must restore both UIs.
        const homePage = await context.newPage();
        homePage.on("pageerror", (error) => errors.push(error.message));
        await homePage.goto(base, { waitUntil: "domcontentloaded" });
        const home = homePage.getByRole("region", { name: "Home", exact: true });
        await home.waitFor();
        await home.locator(".home-session").first().waitFor();
        const showMore = home.locator("button.home-recent-more");
        while (await showMore.isVisible() && await showMore.getAttribute("data-show-less") !== "true") {
          await showMore.click();
        }
        const homeSession = home.locator(`.home-session[href=${JSON.stringify(`?session=${fixture.id}`)}]`);
        assert.equal(await homeSession.count(), 0, "removed projects do not appear in Home's recent tasks");

        // Re-picking the current project restores it while retaining its worktree.
        await openFilesProjectMenu();
        const [restoredByPicker] = await Promise.all([
          waitForWrite("pin-project", session.projectKey),
          page.getByRole("menuitemradio", { checked: true }).click(),
        ]);
        assert.equal(restoredByPicker.status(), 200);
        assert.equal((await api("/api/sessions/ui-state")).state.removedProjects?.[session.projectKey], undefined);
        await showSessions();
        await group(session.projectKey).waitFor();
        await showRecents();
        await page.locator(`[data-row-key=${JSON.stringify(`recent:${fixture.id}`)}]`).waitFor();
        await homeSession.waitFor();
        await homePage.close();
        assert.equal(new URL(page.url()).searchParams.get("session"), fixture.id);
        assert.equal(await page.locator(".sidebar-new-button").getAttribute("title"), sourceCwd, "re-picking the project keeps its current worktree");

        // Removing an empty project works too. Reopen it by typing its folder,
        // which uses useCustomProjectPath rather than the listed-project callback.
        await remove(empty.projectKey);
        await openFilesProjectMenu();
        await page.getByRole("menuitem", { name: /^(Custom path…|Open another project…)$/ }).click();
        const dialog = page.getByRole("dialog", { name: "Select directory", exact: true });
        await dialog.locator("input").first().fill(fixture.empty);
        const [restoredByFolder] = await Promise.all([
          waitForWrite("pin-project", empty.projectKey),
          dialog.getByRole("button", { name: "Select this folder", exact: true }).click(),
        ]);
        assert.equal(restoredByFolder.status(), 200);
        await dialog.waitFor({ state: "detached" });
        await showSessions();
        await group(empty.projectKey).waitFor();

        // The fresh composer's three explicit same-directory picks restore
        // its project without replacing the editor or losing its draft.
        const bar = page.locator(".new-session-context");
        if (mobile && await page.locator(".sidebar-overlay-backdrop").isVisible()) {
          await page.locator(".sidebar-overlay-backdrop").click({ position: { x: page.viewportSize().width - 5, y: 100 } });
        }
        await bar.waitFor();
        await page.waitForURL((url) => url.searchParams.get("cwd") === empty.cwd);
        await input.fill("Keep the same-directory composer draft");
        const composer = await input.elementHandle();
        const composerUrl = page.url();
        for (const source of ["project", "folder", "default-directory"]) {
          await remove(empty.projectKey);
          if (mobile && await page.locator(".sidebar-overlay-backdrop").isVisible()) {
            await page.locator(".sidebar-overlay-backdrop").click({ position: { x: page.viewportSize().width - 5, y: 100 } });
          }
          await bar.locator(".project-picker-button.is-project").click();
          const action = async () => {
            if (source === "project") {
              await page.getByRole("menuitemradio", { checked: true }).click();
            } else if (source === "folder") {
              await page.getByRole("menuitem", { name: /^(Custom path…|Open another project…)$/ }).click();
              const picker = page.getByRole("dialog", { name: "Select directory", exact: true });
              await picker.locator("input").first().fill(fixture.empty);
              await picker.getByRole("button", { name: "Select this folder", exact: true }).click();
              await picker.waitFor({ state: "detached" });
            } else {
              // Supply the current fixture folder as today's directory, so
              // this regression test never creates folders in the user's home.
              await page.route("**/api/default-cwd", (route) => route.fulfill({ json: { cwd: fixture.empty } }));
              await page.getByRole("menuitem", { name: "Use default directory", exact: true }).click();
            }
          };
          const [restored] = await Promise.all([waitForWrite("pin-project", empty.projectKey), action()]);
          if (source === "default-directory") await page.unroute("**/api/default-cwd");
          assert.equal(restored.status(), 200);
          assert.equal((await restored.json()).state.removedProjects?.[empty.projectKey], undefined);
          assert.equal(await composer.evaluate((element) => element.isConnected), true, `${source} keeps the same editor`);
          assert.equal(await input.inputValue(), "Keep the same-directory composer draft");
          assert.equal(page.url(), composerUrl);
        }
        await composer.dispose();
        await showSessions();
        await group(empty.projectKey).waitFor();

        assert.deepEqual((await api("/api/sessions")).sessions.map((entry) => entry.id).sort(), expectedIds);
        assert.equal(readFileSync(session.path, "utf8"), transcript);
        assert.equal(readFileSync(fixture.note, "utf8"), note);
        assert.deepEqual(forbidden, [], "removing and reopening never starts, stops, deletes or prompts a session");
        assert.deepEqual(errors, []);
        console.log(`PASS: ${mobile ? "mobile" : "desktop"} project removal, reload, file picks and all three same-directory composer picks preserve sessions, files and drafts`);
      }, async () => {
        await page.screenshot({ path: join(artifacts, `project-removal-${mobile ? "mobile" : "desktop"}.png`), fullPage: true }).catch(() => {});
      });
    }
  } finally {
    for (const project of projects) {
      // Clear any removal marker before restoring the fixture's original pin.
      await post("/api/sessions/ui-state", { action: "pin-project", projectKey: project.key, root: project.root, pinned: true });
      if (!initialState.projects[project.key]) await post("/api/sessions/ui-state", { action: "pin-project", projectKey: project.key, root: project.root, pinned: false });
    }
  }
}
