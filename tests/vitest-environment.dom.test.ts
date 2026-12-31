'@vitest-environment jsdom';
import { expect, it } from 'vitest';

it('selects jsdom from the file directive rather than the project default', () => {
  expect(expect.getState().environment).toBe('jsdom');
  expect(document.body).toBeInstanceOf(HTMLElement);
});
