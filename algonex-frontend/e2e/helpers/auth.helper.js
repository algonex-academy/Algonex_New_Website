import { expect } from "@playwright/test";

const DEFAULT_PASSWORD = "SecurePass123!";

const API_BASE = process.env.VITE_API_URL || "http://localhost:8000/api/v1";

/**
 * Register a new user via the auth API directly and seed the resulting JWTs
 * into localStorage, then reload so the app picks up the session.
 *
 * /signup no longer serves a password-based signup form (it was
 * intentionally repurposed to the program registration wizard — see
 * App.jsx history, commit 19e20bf) so this can't drive that page's UI
 * anymore; dj-rest-auth's register endpoint already returns access/refresh
 * tokens directly (USE_JWT=True), which is what every other helper here
 * reads from localStorage anyway.
 * Returns { email, password, firstName, lastName }.
 */
export async function registerUser(page, options = {}) {
  const {
    prefix = "test",
    firstName = "Test",
    lastName = "User",
    password = DEFAULT_PASSWORD,
  } = options;

  const email = `${prefix}_${Date.now()}@test.com`;

  const response = await page.request.post(`${API_BASE}/auth/register/`, {
    data: {
      email,
      password1: password,
      password2: password,
      first_name: firstName,
      last_name: lastName,
    },
  });
  if (!response.ok()) {
    throw new Error(`registerUser: register API failed (${response.status()}): ${await response.text()}`);
  }
  const { access, refresh } = await response.json();

  await page.goto("/");
  await page.evaluate(
    ({ access, refresh }) => {
      localStorage.setItem("access_token", access);
      localStorage.setItem("refresh_token", refresh);
    },
    { access, refresh }
  );
  await page.reload();

  // AuthContext fetches /auth/user/ asynchronously after the reload; the
  // navbar only swaps to the avatar/dropdown once that resolves, so wait
  // for it explicitly instead of racing ahead.
  await expect(page.locator(".ant-avatar").first()).toBeVisible({ timeout: 10000 });

  return { email, password, firstName, lastName };
}

/**
 * Log in an existing user via the /signin form.
 * Waits for redirect away from /signin.
 */
export async function loginUser(page, { email, password = DEFAULT_PASSWORD }) {
  await page.goto("/signin");
  await page.getByPlaceholder("Email").fill(email);
  await page.getByPlaceholder("Password").fill(password);

  await page.locator("form").getByRole("button", { name: "Sign In" }).click();
  await page.waitForURL((url) => !url.pathname.includes("/signin"), {
    timeout: 15000,
  });
}

/**
 * Log out the current user via the navbar avatar dropdown.
 */
export async function logoutUser(page) {
  // Open the avatar dropdown
  const avatar = page.locator(".ant-dropdown-trigger").first();
  await avatar.click();

  // Click Logout in the dropdown
  await page.getByText("Logout").click();

  // Wait for Sign In button to appear (confirms logged out)
  await expect(page.getByRole("button", { name: "Sign In" })).toBeVisible({
    timeout: 5000,
  });
}

/**
 * Get auth tokens from localStorage.
 */
export async function getAuthTokens(page) {
  return page.evaluate(() => ({
    access: localStorage.getItem("access_token"),
    refresh: localStorage.getItem("refresh_token"),
  }));
}

/**
 * Clear auth tokens from localStorage (force unauthenticated state).
 * Must navigate to the app first to access localStorage.
 */
export async function clearAuth(page) {
  await page.goto("/");
  await page.evaluate(() => {
    localStorage.removeItem("access_token");
    localStorage.removeItem("refresh_token");
  });
  await page.reload();
}

/**
 * Register + login helper. Returns credentials.
 * Useful for beforeEach blocks that need an authenticated user.
 */
export async function registerAndLogin(page, prefix = "auth") {
  const creds = await registerUser(page, { prefix });
  // Already logged in after registration, no need to login again
  return creds;
}
