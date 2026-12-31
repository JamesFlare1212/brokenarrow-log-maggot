import { vi } from 'vitest';

if (typeof window !== 'undefined') {
  if (!window.CSS?.escape) {
    const { default: escape } = await import('css.escape');
    Object.defineProperty(window, 'CSS', { configurable: true, value: { ...window.CSS, escape } });
  }
  window.CSS.supports ??= () => false;
  const getBoundingClientRect = HTMLElement.prototype.getBoundingClientRect;
  HTMLElement.prototype.getBoundingClientRect = function () {
    return this.classList.contains('recharts-responsive-container')
      ? new DOMRect(0, 0, 640, 200)
      : getBoundingClientRect.call(this);
  };

  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  if (!window.PointerEvent)
    Object.defineProperty(window, 'PointerEvent', {
      value: class PointerEvent extends MouseEvent {
        readonly pointerType: string;
        constructor(type: string, options: PointerEventInit = {}) {
          super(type, options);
          this.pointerType = options.pointerType ?? 'mouse';
        }
      },
    });
  const openPopovers = new WeakMap<HTMLElement, string>();
  HTMLElement.prototype.showPopover ??= function () {
    const mode = this.getAttribute('popover');
    if (mode === null) return;
    openPopovers.set(this, mode);
    this.removeAttribute('popover');
  };
  HTMLElement.prototype.hidePopover ??= function () {
    const mode = openPopovers.get(this);
    if (mode === undefined) return;
    this.setAttribute('popover', mode);
    openPopovers.delete(this);
  };
  HTMLDialogElement.prototype.showModal ??= function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function () {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
  Element.prototype.getAnimations ??= () => [];
  HTMLElement.prototype.hasPointerCapture ??= () => false;
  HTMLElement.prototype.setPointerCapture ??= () => {};
  HTMLElement.prototype.releasePointerCapture ??= () => {};
  HTMLElement.prototype.scrollIntoView ??= () => {};
}
