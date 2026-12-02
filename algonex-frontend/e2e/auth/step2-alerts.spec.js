import { test, expect } from "@playwright/test";
import { antMessage } from "../helpers/selectors.js";

async function completeFreeRegistration(page, email) {
  await page.goto("/register");
  await page.getByPlaceholder("First name").fill("Dup");
  await page.getByPlaceholder("Last name").fill("Test");
  await page.getByPlaceholder("you@example.com").fill(email);
  await page.getByPlaceholder("+91 98765 43210").fill("9876543210");
  await page.getByRole("button", { name: /Continue/ }).click();
  await expect(page.getByRole("heading", { name: "Program & Batch Details" })).toBeVisible({ timeout: 20000 });

  await page.locator("#dob").fill("2000-01-01");
  await page.locator("#parent_phone").fill("9876500000");
  await page.getByPlaceholder("Bangalore").fill("Hyderabad");
  await page.getByPlaceholder("Indian Institute of Technology").fill("JNTU");
  await page.getByPlaceholder("Computer Science").fill("CSE");
  await page.getByPlaceholder(/3rd Year/).fill("3rd Year");
  await page.locator("#batch_type_code").click();
  await page.locator(".ant-select-item-option").filter({ hasText: "Campus Crew" }).click();
  await page.locator("#why_join").fill("Learn.");
  await page.locator("#terms_agreed").check();
  await page.getByRole("button", { name: /Continue/ }).click();

  await expect(page.getByRole("heading", { name: "Fees & Confirmation" })).toBeVisible({ timeout: 20000 });
  await page.locator("#password").fill("SecurePass123!");
  await page.locator("#confirm_password").fill("SecurePass123!");
  await page.locator("#consent_confirm").check();
  await page.getByRole("button", { name: /Complete Registration/ }).click();
  await expect(page.getByText("Registration Complete!")).toBeVisible({ timeout: 15000 });
}

test.describe("Duplicate registration — OTP ownership verification", () => {
  test("re-registering a completed email shows the OTP verification gate", async ({ page }) => {
    const email = `dup_${Date.now()}@test.com`;
    await completeFreeRegistration(page, email);

    // Attempt a second registration with the same, now-registered email
    await page.goto("/register");
    await page.getByPlaceholder("First name").fill("Dup");
    await page.getByPlaceholder("Last name").fill("Test");
    await page.getByPlaceholder("you@example.com").fill(email);
    await page.getByPlaceholder("+91 98765 43210").fill("9876543210");
    await page.getByRole("button", { name: /Continue/ }).click();

    await expect(page.getByRole("heading", { name: "Verify it's you" })).toBeVisible({ timeout: 20000 });
    await expect(page.getByText(email)).toBeVisible();
    await expect(page.getByPlaceholder("123456")).toBeVisible();

    // Program & Batch Details must not be reachable without verifying
    await expect(page.getByRole("heading", { name: "Program & Batch Details" })).toHaveCount(0);
  });

  test("wrong OTP code is rejected", async ({ page }) => {
    const email = `dupwrong_${Date.now()}@test.com`;
    await completeFreeRegistration(page, email);

    await page.goto("/register");
    await page.getByPlaceholder("First name").fill("Dup");
    await page.getByPlaceholder("Last name").fill("Test");
    await page.getByPlaceholder("you@example.com").fill(email);
    await page.getByPlaceholder("+91 98765 43210").fill("9876543210");
    await page.getByRole("button", { name: /Continue/ }).click();
    await expect(page.getByPlaceholder("123456")).toBeVisible({ timeout: 20000 });

    await page.getByPlaceholder("123456").fill("000000");
    await page.getByRole("button", { name: /Verify & Continue/ }).click();
    await expect(page.locator(antMessage)).toBeVisible({ timeout: 20000 });
  });

  test("a brand-new email does not trigger the OTP gate", async ({ page }) => {
    const email = `fresh_${Date.now()}@test.com`;
    await page.goto("/register");
    await page.getByPlaceholder("First name").fill("Fresh");
    await page.getByPlaceholder("Last name").fill("User");
    await page.getByPlaceholder("you@example.com").fill(email);
    await page.getByPlaceholder("+91 98765 43210").fill("9876543210");
    await page.getByRole("button", { name: /Continue/ }).click();

    await expect(page.getByRole("heading", { name: "Program & Batch Details" })).toBeVisible({ timeout: 20000 });
  });
});
