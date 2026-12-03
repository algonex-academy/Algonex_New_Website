import { test, expect } from "@playwright/test";

const API_BASE = process.env.VITE_API_URL || "http://localhost:8000/api/v1";

async function fillStep1(page, { firstName = "RegTest", lastName = "User", email, phone = "9876543210" } = {}) {
  await page.goto("/register");
  await page.getByPlaceholder("First name").fill(firstName);
  await page.getByPlaceholder("Last name").fill(lastName);
  await page.getByPlaceholder("you@example.com").fill(email);
  await page.getByPlaceholder("+91 98765 43210").fill(phone);
  await page.getByRole("button", { name: /Continue/ }).click();
  await expect(page.getByRole("heading", { name: "Section B: Personal & Academic Details" })).toBeVisible({ timeout: 20000 });
}

async function fillStep2Academic(page) {
  await page.locator("#dob").fill("2000-01-01");
  await page.locator("#parent_phone").fill("9876500000");
  await page.getByPlaceholder("Bangalore").fill("Hyderabad");
  await page.getByPlaceholder("Indian Institute of Technology").fill("JNTU");
  await page.getByPlaceholder("Computer Science").fill("CSE");
  await page.getByPlaceholder(/3rd Year/).fill("3rd Year");
}

test.describe("2-Step Registration Wizard", () => {
  test("step indicator shows 3 steps (Basic Info, Profile Details, Done)", async ({ page }) => {
    await page.goto("/register");
    await expect(page.locator(".ant-steps")).toBeVisible();
    await expect(page.locator(".ant-steps-item")).toHaveCount(3);
    await expect(page.locator(".ant-steps-item-active")).toBeVisible();
  });

  test("step 1 renders all fields, no password", async ({ page }) => {
    await page.goto("/register");
    await expect(page.getByPlaceholder("First name")).toBeVisible();
    await expect(page.getByPlaceholder("Last name")).toBeVisible();
    await expect(page.getByPlaceholder("you@example.com")).toBeVisible();
    await expect(page.getByPlaceholder("+91 98765 43210")).toBeVisible();
    await expect(page.getByRole("button", { name: /Continue/ })).toBeVisible();
    await expect(page.getByPlaceholder("Password")).toHaveCount(0);
  });

  test("step 1 validation: empty required fields", async ({ page }) => {
    await page.goto("/register");
    await page.getByRole("button", { name: /Continue/ }).click();
    await expect(page.getByText("Please enter your first name")).toBeVisible();
    await expect(page.getByText("Please enter your last name")).toBeVisible();
    await expect(page.getByText("Please enter your email")).toBeVisible();
    await expect(page.getByText("Please enter your phone number")).toBeVisible();
  });

  test("step 1 validation: invalid email", async ({ page }) => {
    await page.goto("/register");
    await page.getByPlaceholder("you@example.com").fill("bademail");
    await page.getByRole("button", { name: /Continue/ }).click();
    await expect(page.getByText("Please enter a valid email")).toBeVisible();
  });

  test("step 1 validation: invalid phone number format", async ({ page }) => {
    await page.goto("/register");
    await page.getByPlaceholder("+91 98765 43210").fill("12345");
    await page.getByRole("button", { name: /Continue/ }).click();
    await expect(page.getByText("Please enter a valid 10-digit mobile number")).toBeVisible();
  });

  test("step 2 renders academic + program fields, no employment/interest fields", async ({ page }) => {
    await fillStep1(page, { email: `s2_${Date.now()}@test.com` });

    await expect(page.locator("#dob")).toBeVisible();
    await expect(page.locator("#parent_phone")).toBeVisible();
    await expect(page.getByPlaceholder("Bangalore")).toBeVisible();
    await expect(page.getByPlaceholder("Indian Institute of Technology")).toBeVisible();
    await expect(page.getByPlaceholder("Computer Science")).toBeVisible();
    await expect(page.getByText("Registration Type", { exact: true })).toBeVisible();
    await expect(page.getByText(/Why do you want to join ALGONEX/)).toBeVisible();

    await expect(page.getByText("Employment Status")).toHaveCount(0);
    await expect(page.getByText("What are you interested in?")).toHaveCount(0);
  });

  test("step 2 'Back' returns to step 1 with data preserved", async ({ page }) => {
    await fillStep1(page, { firstName: "BackTest", email: `back_${Date.now()}@test.com` });
    await page.getByRole("button", { name: /Back/ }).click();
    await expect(page.getByPlaceholder("First name")).toHaveValue("BackTest");
  });

  test("step 2 validation: required fields", async ({ page }) => {
    await fillStep1(page, { email: `s2val_${Date.now()}@test.com` });
    await page.getByRole("button", { name: /Complete Registration/ }).click();
    await expect(page.getByText("Please enter your date of birth")).toBeVisible();
    await expect(page.getByText("Please enter a parent/guardian contact number")).toBeVisible();
    await expect(page.getByText("Please enter your city/location")).toBeVisible();
    await expect(page.getByText("Please enter your college")).toBeVisible();
    await expect(page.getByText("Please select a registration type")).toBeVisible();
  });

  test("Campus Crew batch type hides the program picker; a program-requiring one shows it", async ({ page }) => {
    await fillStep1(page, { email: `dyn_${Date.now()}@test.com` });
    await fillStep2Academic(page);

    await page.locator("#batch_type_code").click();
    await page.locator(".ant-select-item-option").filter({ hasText: "Campus Crew" }).click();
    await expect(page.locator(".ant-select-dropdown")).toBeHidden();
    await expect(page.getByText("Program / Batch")).toHaveCount(0);

    // Re-opening a Select that already shows a selected value: the rendered
    // selection item visually overlaps the hidden search input, so force the
    // click past Playwright's pointer-interception check.
    await page.locator("#batch_type_code").click({ force: true });
    await page.locator(".ant-select-item-option").filter({ hasText: "ALGONEX-SPARK" }).click();
    await expect(page.getByText("Program / Batch")).toBeVisible({ timeout: 5000 });
  });

  test("complete a free (Campus Crew) registration end to end, shows Student ID", async ({ page }) => {
    await fillStep1(page, { email: `crew_${Date.now()}@test.com` });
    await fillStep2Academic(page);

    await page.locator("#batch_type_code").click();
    await page.locator(".ant-select-item-option").filter({ hasText: "Campus Crew" }).click();
    await page.locator("#why_join").fill("I want to build real projects.");

    // No program selected for Campus Crew — no fee section should appear.
    await expect(page.locator("#total_amount")).toHaveCount(0);

    await page.locator("#password").fill("SecurePass123!");
    await page.locator("#confirm_password").fill("SecurePass123!");
    await page.locator("#terms_agreed").check();
    await page.getByRole("button", { name: /Complete Registration/ }).click();

    await expect(page.getByText("Registration Confirmed!")).toBeVisible({ timeout: 15000 });
    await expect(page.getByText(/^\d{2}CREW\d{6}$/)).toBeVisible();
  });

  test("selecting a paid program reveals the fee section inline, no extra step", async ({ page }) => {
    const res = await page.request.get(`${API_BASE}/courses/?batch_type=ELITE`);
    const data = await res.json();
    const programs = (data.data?.results || data.results || data.data || data || []).filter(
      (p) => Number(p.price) > 0
    );
    test.skip(!programs.length, "No seeded paid ELITE program to test the fee section against");

    await fillStep1(page, { email: `fee_${Date.now()}@test.com` });
    await fillStep2Academic(page);
    await page.locator("#batch_type_code").click();
    await page.locator(".ant-select-item-option").filter({ hasText: "ELITE" }).click();
    await expect(page.locator(".ant-select-dropdown")).toBeHidden();

    await expect(page.locator("#total_amount")).toHaveCount(0);

    await page.locator("#program_slug").click();
    await page.locator(".ant-select-item-option").filter({ hasText: programs[0].name }).click();

    await expect(page.getByText("Section D: Payment Gateway", { exact: true })).toBeVisible({ timeout: 5000 });
    await expect(page.locator("#total_amount")).toBeVisible();
    await expect(page.locator("#registration_fee_paying")).toBeVisible();
  });

  test("fee section rejects a registration fee greater than the total amount", async ({ page }) => {
    const res = await page.request.get(`${API_BASE}/courses/?batch_type=ELITE`);
    const data = await res.json();
    const programs = (data.data?.results || data.results || data.data || data || []).filter(
      (p) => Number(p.price) > 0
    );
    test.skip(!programs.length, "No seeded paid ELITE program to test the fee section against");

    await fillStep1(page, { email: `feereject_${Date.now()}@test.com` });
    await fillStep2Academic(page);
    await page.locator("#batch_type_code").click();
    await page.locator(".ant-select-item-option").filter({ hasText: "ELITE" }).click();
    await expect(page.locator(".ant-select-dropdown")).toBeHidden();
    await page.locator("#program_slug").click();
    await page.locator(".ant-select-item-option").filter({ hasText: programs[0].name }).click();
    await page.locator("#why_join").fill("Learn full stack development.");

    await expect(page.locator("#total_amount")).toBeVisible({ timeout: 5000 });
    await page.locator("#total_amount").fill("1000");
    await page.locator("#registration_fee_paying").fill("5000");
    await page.locator("#password").fill("SecurePass123!");
    await page.locator("#confirm_password").fill("SecurePass123!");
    await page.locator("#terms_agreed").check();
    await page.getByRole("button", { name: /Complete Registration/ }).click();
    await expect(page.getByText("Cannot exceed the total amount")).toBeVisible();
  });

  test("Profile Details requires a password for a first-time identity", async ({ page }) => {
    await fillStep1(page, { firstName: "PwReqTest", email: `pwreq_${Date.now()}@test.com` });
    await fillStep2Academic(page);
    await page.locator("#batch_type_code").click();
    await page.locator(".ant-select-item-option").filter({ hasText: "Campus Crew" }).click();
    await page.locator("#why_join").fill("Learn.");
    await page.locator("#terms_agreed").check();
    await page.getByRole("button", { name: /Complete Registration/ }).click();
    await expect(page.getByText("Please enter a password")).toBeVisible();
  });

  test("Profile Details rejects mismatched password confirmation", async ({ page }) => {
    await fillStep1(page, { firstName: "PwMismatch", email: `pwmismatch_${Date.now()}@test.com` });
    await fillStep2Academic(page);
    await page.locator("#batch_type_code").click();
    await page.locator(".ant-select-item-option").filter({ hasText: "Campus Crew" }).click();
    await page.locator("#why_join").fill("Learn.");
    await page.locator("#password").fill("SecurePass123!");
    await page.locator("#confirm_password").fill("DifferentPass456!");
    await page.locator("#terms_agreed").check();
    await page.getByRole("button", { name: /Complete Registration/ }).click();
    await expect(page.getByText("Passwords do not match")).toBeVisible();
  });

  test("success screen: 'Sign In' → /signin", async ({ page }) => {
    await fillStep1(page, { firstName: "PwTest", email: `pw_${Date.now()}@test.com` });
    await fillStep2Academic(page);
    await page.locator("#batch_type_code").click();
    await page.locator(".ant-select-item-option").filter({ hasText: "Campus Crew" }).click();
    await page.locator("#why_join").fill("Learn.");
    await page.locator("#password").fill("SecurePass123!");
    await page.locator("#confirm_password").fill("SecurePass123!");
    await page.locator("#terms_agreed").check();
    await page.getByRole("button", { name: /Complete Registration/ }).click();
    await expect(page.getByText("Registration Confirmed!")).toBeVisible({ timeout: 15000 });

    const successCard = page.getByTestId("registration-success");
    await successCard.getByRole("button", { name: "Sign In" }).click();
    await page.waitForURL(/signin/);
  });

  test("success screen: 'Browse Programs' → /programs", async ({ page }) => {
    await fillStep1(page, { firstName: "BrowseTest", email: `browse_${Date.now()}@test.com` });
    await fillStep2Academic(page);
    await page.locator("#batch_type_code").click();
    await page.locator(".ant-select-item-option").filter({ hasText: "Campus Crew" }).click();
    await page.locator("#why_join").fill("Learn.");
    await page.locator("#password").fill("SecurePass123!");
    await page.locator("#confirm_password").fill("SecurePass123!");
    await page.locator("#terms_agreed").check();
    await page.getByRole("button", { name: /Complete Registration/ }).click();
    await expect(page.getByText("Registration Confirmed!")).toBeVisible({ timeout: 15000 });

    const successCard = page.getByTestId("registration-success");
    await successCard.getByRole("button", { name: "Browse Programs" }).click();
    await page.waitForURL(/programs/);
  });

  test("pre-selected program via ?program=slug auto-selects its batch type", async ({ page }) => {
    const res = await page.request.get(`${API_BASE}/courses/?batch_type=SPARK`);
    const data = await res.json();
    const programs = data.data?.results || data.results || data.data || data || [];
    test.skip(!programs.length, "No seeded SPARK program");

    await page.goto(`/register?program=${programs[0].slug}`);
    await expect(page.getByText("Register for")).toBeVisible({ timeout: 5000 });
  });
});
