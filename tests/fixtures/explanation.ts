import { screen } from '@testing-library/react';

export function explanation() {
  return (
    document.querySelector<HTMLElement>('[data-slot="popover-content"]') ??
    screen.getByRole('tooltip')
  );
}
