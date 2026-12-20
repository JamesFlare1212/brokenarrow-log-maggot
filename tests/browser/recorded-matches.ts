import { expect, type Locator, type Page } from '@playwright/test';
import type { Match } from '@ba/contracts';

export async function showRecordedMatches(page: Page, fids: string[]) {
  const response = await page.request.post('/__fixtures/rpc', {
    data: { method: 'matches.list', input: {} },
  });
  await expect(response).toBeOK();
  const { value }: { value: Match[] } = await response.json();
  const matches = value.filter((match) => match.fid && fids.includes(match.fid));
  expect(matches.map((match) => match.fid).sort()).toEqual([...fids].sort());
  await page.route('**/__fixtures/rpc', (route) =>
    route.request().postDataJSON().method === 'matches.list'
      ? route.fulfill({ json: { value: matches } })
      : route.fallback(),
  );
}

export async function openRadarProfile(page: Page, fid: string, id: string, name: string) {
  await showRecordedMatches(page, [fid]);
  await page.goto('/#radar');
  const radar = page.locator('.page-radar');
  await radar.getByRole('button', { name: '上一局', exact: true }).click();
  await expect(radar.locator('.match-id')).toHaveText(`#${fid}`);
  return openRecordedProfile(page, radar.getByRole('button', { name, exact: true }), id, name);
}

export async function openRecordedProfile(page: Page, trigger: Locator, id: string, name: string) {
  const [report] = await Promise.all([
    page.waitForResponse((response) => {
      if (!response.url().endsWith('/__fixtures/rpc')) return false;
      const { method, input } = response.request().postDataJSON();
      return method === 'players.report' && input.id === id;
    }),
    trigger.click(),
  ]);
  expect(report.status(), `players.report for #${id}`).toBe(200);
  return page.getByRole('dialog', { name: `${name} · #${id}`, exact: true });
}
