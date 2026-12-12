import { expect, test } from "@playwright/test";

// SEIT-C01 mount/open/reset through the real root page; control names from the S4 checkpoint (from-ui.md).
test("SEIT-C01 root opens the Austin example without login and reset forgets the case", async ({ page }) => {
  await page.goto("/");
  const open = page.getByRole("button", { name: "Try an Austin example" });
  await expect(open).toBeVisible();
  await expect(page.getByRole("textbox", { name: /password/i })).toHaveCount(0);

  const created = page.waitForResponse((r) => r.url().endsWith("/api/cases/demo") && r.request().method() === "POST");
  await open.click();
  const response = await created;
  expect(response.status()).toBe(201);
  const { caseId } = await response.json() as { caseId: string };
  await expect(page.getByRole("heading", { name: "Explore trial sites" })).toBeVisible();

  const before = await page.request.get(`/api/cases/${caseId}`);
  expect(before.status()).toBe(200);
  expect((await before.json()).profile.imagingDate).toEqual({ status: "unknown" });

  await page.getByRole("button", { name: "Reset demo" }).click();
  await page.getByRole("button", { name: "Forget this journey" }).click();
  await expect(page.getByRole("button", { name: "Try an Austin example" })).toBeVisible();
  expect((await page.request.get(`/api/cases/${caseId}`)).status()).toBe(404);
});

test("SEIT-C01 negative: another browser session cannot read the opened case", async ({ page, browser }) => {
  await page.goto("/");
  const created = page.waitForResponse((r) => r.url().endsWith("/api/cases/demo") && r.request().method() === "POST");
  await page.getByRole("button", { name: "Try an Austin example" }).click();
  const { caseId } = await (await created).json() as { caseId: string };
  const other = await browser.newContext();
  try {
    expect((await other.request.get(new URL(`/api/cases/${caseId}`, page.url()).href)).status()).toBe(404);
  } finally {
    await other.close();
  }
});
