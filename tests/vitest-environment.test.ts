import { expect, it } from 'vitest';
import config from '../vitest.config';

it('runs an unannotated suite in the default Node project', () => {
  expect(config.test?.projects).toBeUndefined();
  expect(expect.getState().environment).toBe('node');
  expect(typeof document).toBe('undefined');
});
