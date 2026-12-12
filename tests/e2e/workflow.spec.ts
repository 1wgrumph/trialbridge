import { expect, test, type Page } from "@playwright/test";

// SEIT-C04/C12 core browser flow on the real app: keyboard card selection without the map,
// pin-to-card focus after opening the collapsed-by-default map, and clinical evidence unchanged by a price sort.
async function openExample(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Try an Austin example" }).click();
  const results = page.getByRole("region", { name: "Site results" });
  await expect(results.getByRole("button", { name: "Sample Cancer Institute", exact: true })).toBeVisible();
  return results;
}

test("SEIT-C04 keyboard selects a card with the map absent; price sort leaves clinical evidence unchanged", async ({ page }) => {
  const results = await openExample(page);
  // Owner default: the map starts collapsed at every width.
  await expect(results.getByRole("button", { name: "Show map" })).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("region", { name: "Site map" })).toBeHidden();

  const card = results.getByRole("button", { name: "Sample Cancer Institute", exact: true });
  await card.focus();
  await page.keyboard.press("Enter");
  await expect(card).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("tab", { name: "Criteria & Questions" }).click();
  const evidence = page.getByRole("region", { name: "Clinical evidence" });
  await expect(evidence.getByRole("article").first()).toBeVisible();
  const before = await evidence.innerText();
  await page.getByLabel("Sort sites by").selectOption("estimated_cost");
  await expect(page.getByLabel("Sort sites by")).toHaveValue("estimated_cost");
  expect(await evidence.innerText()).toBe(before);
  await page.getByRole("tab", { name: "Travel & Replan" }).click();
  const practical = page.getByRole("region", { name: "Practical fit" });
  await expect(practical.first()).toBeVisible();
  await expect(practical.getByRole("region", { name: "Clinical evidence" })).toHaveCount(0);
});

test("SEIT-C04 map pin selection moves focus to its card", async ({ page }) => {
  const results = await openExample(page);
  const map = page.getByRole("region", { name: "Site map" });
  await expect(map).toBeHidden();
  await results.getByRole("button", { name: "Show map" }).click();
  await expect(results.getByRole("button", { name: "Hide map" })).toHaveAttribute("aria-expanded", "true");
  await expect(map).toBeVisible();
  await map.getByRole("button", { name: /Select Sample Cancer Institute/ }).click();
  await expect(page.locator(":focus")).toContainText("Sample Cancer Institute");
  await expect(page.getByRole("region", { name: "Site results" }).getByRole("button", { name: "Sample Cancer Institute", exact: true }))
    .toHaveAttribute("aria-pressed", "true");
});
