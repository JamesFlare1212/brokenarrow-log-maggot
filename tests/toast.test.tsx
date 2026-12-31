'@vitest-environment jsdom';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';
import { createToaster, Toaster } from '../apps/web/src/components/ui/toast';

afterEach(cleanup);

it('announces a notification in the app language and lets the user dismiss it', async () => {
  const toast = createToaster({ duration: Infinity });
  render(<Toaster toaster={toast} />);
  act(() => toast.success('已复制'));
  const region = await screen.findByRole('region', { name: '通知' });
  expect(within(region).getByText('已复制')).toBeTruthy();
  await userEvent.click(within(region).getByRole('button', { name: '关闭通知' }));
  await waitFor(() => expect(within(region).queryByText('已复制')).toBeNull());
});
