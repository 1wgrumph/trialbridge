import { expect, test } from "@playwright/test";

// SEIT-C05-N UI: the improvement replay is shown on the real app and offers no promotion control.
test("SEIT-C05-N replay panel compares before/after and cannot promote", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Try an Austin example" }).click();
  const panel = page.getByRole("region", { name: "Skill improvement replay" });
  await panel.getByRole("button", { name: "Run replay comparison" }).click();
  await expect(panel.getByText("Event venue only")).toBeVisible();
  await expect(page.getByRole("button", { name: /promote|publish|deploy|apply/i })).toHaveCount(0);
});
