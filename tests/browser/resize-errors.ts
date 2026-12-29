import type { Page } from '@playwright/test';

declare function reportResizeError(message: string): Promise<void>;

export async function watchResizeErrors(page: Page) {
  const errors: string[] = [];
  await page.exposeFunction('reportResizeError', (message: string) => {
    errors.push(message);
  });
  await page.addInitScript(() => {
    window.addEventListener('error', ({ message }) => {
      if (message.startsWith('ResizeObserver loop')) void reportResizeError(message);
    });
  });
  return errors;
}
