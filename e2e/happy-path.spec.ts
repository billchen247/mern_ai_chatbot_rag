import { expect, test } from '@playwright/test';

test('register → chat → knowledge base → cited answer → rename → logout', async ({ page }) => {
  const email = `e2e-${Date.now()}@example.com`;

  // 1. Register
  await page.goto('/register');
  await page.getByLabel('Name').fill('E2E User');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('password123');
  await page.getByRole('button', { name: 'Register' }).click();
  await expect(page.getByRole('button', { name: 'Log out' })).toBeVisible();

  // 2-3. New conversation + general chat message
  await page.getByRole('button', { name: '+ New conversation' }).click();
  await expect(page).toHaveURL(/\/chat\/[0-9a-f]{24}$/);
  await page.getByLabel('Message').fill('Hello e2e');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText('Mock reply (openai/gpt-4o-mini): Hello e2e')).toBeVisible();

  // 4-6. Knowledge base + upload + wait for processing
  await page.getByRole('link', { name: 'Knowledge bases' }).click();
  await page.getByLabel('New knowledge base name').fill('Atlas KB');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('heading', { name: 'Atlas KB' })).toBeVisible();
  await page.getByLabel('Upload documents').setInputFiles({
    name: 'atlantis.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('The capital of Atlantis is Poseidonia, a city of silver towers.'),
  });
  await expect(page.getByTestId('status-atlantis.txt')).toHaveText('completed', { timeout: 20_000 });

  // 7-8. Ask using the knowledge base, verify answer + citation
  await page.getByRole('link', { name: 'Chat', exact: true }).click();
  await page.getByRole('button', { name: '+ New conversation' }).click();
  await page.getByLabel(/^Mode(?!l)/).selectOption('knowledge');
  await page.getByLabel(/^Knowledge base/).selectOption({ label: 'Atlas KB' });
  await page.getByLabel('Message').fill('What is the capital of Atlantis?');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText('According to the knowledge base')).toBeVisible();
  const citation = page.getByRole('button', { name: 'Open source S1' });
  await expect(citation).toBeVisible();

  // 9. Open cited source
  await citation.click();
  await expect(page.getByTestId('source-content')).toContainText('Poseidonia');

  // 10. Rename the first conversation
  await page.getByRole('button', { name: 'Rename Hello e2e' }).click();
  await page.getByLabel('Conversation title').fill('Renamed chat');
  await page.getByLabel('Conversation title').press('Enter');
  await expect(page.getByRole('link', { name: 'Renamed chat' })).toBeVisible();

  // 11. Logout
  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page.getByRole('heading', { name: 'Log in' })).toBeVisible();
});
