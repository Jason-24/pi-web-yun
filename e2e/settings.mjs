/** Enter the embedded settings workspace through desktop or phone navigation. */
export async function openSettings(page, section = "General") {
  const showSidebar = page.getByRole("button", { name: "Show sidebar", exact: true });
  if (await showSidebar.isVisible()) await showSidebar.click();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const settings = page.getByRole("region", { name: "Settings", exact: true });
  await settings.waitFor();
  await settings.getByRole("button", { name: section, exact: true }).filter({ visible: true }).click();
  return settings;
}

/** Follow the guarded exit on desktop and phone. */
export async function closeSettings(page) {
  const settings = page.getByRole("region", { name: "Settings", exact: true });
  await settings.locator(".settings-workspace-back, .settings-dialog-close").click();
  await settings.waitFor({ state: "hidden" });
}

/** A custom provider's settings sit in its row menu; the row itself shows or hides its models. */
export async function openProviderSettings(page, settings, provider, { more = "More actions", item = "Settings" } = {}) {
  await settings.getByRole("button", { name: `${more} · ${provider}`, exact: true }).filter({ visible: true }).click();
  await page.getByRole("menuitem", { name: item, exact: true }).filter({ visible: true }).click();
}