import { expect, test } from '@playwright/test';
import { defaultPresets } from '../src/utils/theme-presets';

test.beforeEach(async ({ page, baseURL }) => {
  // Keep fonts and analytics off the critical path for these local checks.
  await page.route(url => url.origin !== baseURL, route => route.abort());
});

test('switches default preset colors before a preset is saved', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');

  const root = page.locator('html');
  const toggle = page.getByRole('button', { name: 'Toggle theme' });
  const { light, dark } = defaultPresets.claymorphism.styles;

  await expect(page.getByRole('combobox')).toHaveText('Claymorphism');
  await expect(root).toHaveCSS('--background', dark.background);
  expect(await page.evaluate(() => localStorage.getItem('themePreset'))).toBeNull();

  await toggle.click();
  await expect(root).toHaveAttribute('data-theme', 'light');
  await expect(root).toHaveCSS('--background', light.background);

  await toggle.click();
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await expect(root).toHaveCSS('--background', dark.background);
  expect(await page.evaluate(() => localStorage.getItem('themePreset'))).toBeNull();
});

test('restores a selected preset after reload and toggles its colors', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');

  const root = page.locator('html');
  const selector = page.getByRole('combobox');
  const { light, dark } = defaultPresets['modern-minimal'].styles;

  await selector.click();
  await page.getByRole('option', { name: 'Modern Minimal', exact: true }).click();
  await expect(root).toHaveCSS('--background', dark.background);
  expect(await page.evaluate(() => localStorage.getItem('themePreset'))).toBe('modern-minimal');

  await page.reload();
  await expect(selector).toHaveText('Modern Minimal');
  await expect(root).toHaveCSS('--background', dark.background);

  await page.getByRole('button', { name: 'Toggle theme' }).click();
  await expect(root).toHaveCSS('--background', light.background);
});
