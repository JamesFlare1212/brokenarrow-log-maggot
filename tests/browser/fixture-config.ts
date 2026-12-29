import type { Page } from '@playwright/test';
import type { Bootstrap, PublicConfig } from '@ba/contracts';

export function setFixtureConfig(page: Page, patch: Partial<PublicConfig>) {
  return page.route('**/__fixtures/rpc', async (route) => {
    if (route.request().postDataJSON().method !== 'app.bootstrap') return route.continue();
    const response = await route.fetch();
    const json: { value: Bootstrap } = await response.json();
    Object.assign(json.value.config, patch);
    await route.fulfill({ response, json });
  });
}
