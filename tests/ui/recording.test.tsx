'@vitest-environment jsdom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { type Bootstrap, type RpcOutputs, configSchema } from '@ba/contracts';
import { ReplaysPanel } from '@/features/replays/ReplaysPanel';
import { deferred } from '../fixtures/deferred';
import { nativeFixture, wrapper, bootstrapForApp, renderApp } from './native';

describe('auto-record controls and preview', () => {
  it('keeps only the saved folder accessible via the old recording routes after retirement', async () => {
    history.replaceState(null, '', '#replays');
    const initial = bootstrapForApp();
    initial.version.current = '4.10.0';
    initial.config.replayEnabled = true;
    const native = nativeFixture(initial, { 'replays.open': () => null });
    renderApp(native.api);
    const notice = await screen.findByRole('note', { name: '对局录像已于 v4.10.0 退役' });
    await userEvent.setup().click(within(notice).getByRole('button', { name: '打开目录' }));
    expect(screen.queryByRole('switch', { name: '自动录制' })).toBeNull();
    expect(screen.queryByRole('button', { name: '对局录像' })).toBeNull();
    act(() => {
      history.pushState(null, '', '#settings/recording');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    const settings = await screen.findByRole('tabpanel', { name: '本地录像文件' });
    expect(within(settings).getByRole('note')).toBeTruthy();
    expect(within(settings).queryByRole('switch')).toBeNull();
    expect(native.calls.filter(({ method }) => /^(replays|displays)\./.test(method))).toEqual([
      { method: 'replays.open', input: null },
    ]);
  });

  it('opens the configured recording directory beside its path', async () => {
    const native = nativeFixture(bootstrapForApp(), { 'replays.open': () => null });
    render(<ReplaysPanel />, { wrapper: wrapper(native.api) });
    const input = await screen.findByRole('textbox', { name: '保存目录' });
    const directory = input.closest('footer')!;
    await userEvent.setup().click(within(directory).getByRole('button', { name: '打开目录' }));
    expect(native.callsFor('replays.open')).toEqual([{ method: 'replays.open', input: null }]);
  });

  it.each([
    ['删除全部录像', 0],
    ['删除 30 天前录像', 30],
  ] as const)('cleans recordings only after confirming %s', async (name, days) => {
    const user = userEvent.setup();
    const clean = vi.fn(() => ({ removed: 1 }));
    const list = vi.fn(() => []);
    const native = nativeFixture(bootstrapForApp(), {
      'replays.clean': clean,
      'replays.list': list,
    });
    render(<ReplaysPanel />, { wrapper: wrapper(native.api) });
    const open = async () => {
      await user.click(await screen.findByRole('button', { name: '操作' }));
      await user.click(await screen.findByRole('menuitem', { name }));
      return within(await screen.findByRole('alertdialog', { name }));
    };
    await user.click((await open()).getByRole('button', { name: '取消' }));
    expect(clean).not.toHaveBeenCalled();
    expect(list).toHaveBeenCalledTimes(1);
    await user.click((await open()).getByRole('button', { name }));
    expect(clean).toHaveBeenCalledExactlyOnceWith({ days });
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  });

  it('switches the replay library between cards and a list without reloading recordings', async () => {
    const native = nativeFixture(bootstrapForApp(), {
      'replays.list': () => [
        {
          id: 'view-switch.webm',
          fid: null,
          map: 'Dam',
          uploaderId: null,
          uploaderName: 'Raven',
          teamId: null,
          size: 1024,
          createdAt: 1700000000000,
          durationSec: 60,
          test: true,
        },
      ],
    });
    render(<ReplaysPanel />, { wrapper: wrapper(native.api) });
    await screen.findByRole('button', { name: '播放: Dam' });
    const library = within(screen.getByRole('list', { name: '录像库' }));
    const user = userEvent.setup();
    const grid = screen.getByRole('button', { name: '网格视图' });
    const list = screen.getByRole('button', { name: '列表视图' });
    expect(grid.getAttribute('aria-pressed')).toBe('true');
    expect(library.getByRole('button', { name: '播放: Dam' })).toBeTruthy();
    await user.click(list);
    expect(list.getAttribute('aria-pressed')).toBe('true');
    expect(library.getByRole('button', { name: '播放: Dam' })).toBeTruthy();
    await user.click(library.getByRole('button', { name: '操作: Dam' }));
    expect(await screen.findByRole('menuitem', { name: '删除' })).toBeTruthy();
    await user.keyboard('{Escape}');
    await user.click(grid);
    expect(grid.getAttribute('aria-pressed')).toBe('true');
    expect(native.callsFor('replays.list')).toHaveLength(1);
  });

  it('toggles directly only from the switch and keeps settings behind their own button', async () => {
    history.replaceState(null, '', '#replays');
    const initial = bootstrapForApp();
    initial.config.replayEnabled = false;
    const native = nativeFixture(initial, { 'displays.thumbnail': () => null });
    renderApp(native.api);
    const toggle = (await screen.findByRole('switch', {
      name: '自动录制',
    })) as HTMLInputElement;
    const user = userEvent.setup();

    await user.click(screen.getByText('自动录制'));
    await user.click(toggle.parentElement!);
    expect(native.callsFor('config.update')).toHaveLength(0);
    expect(screen.queryByRole('dialog')).toBeNull();

    await user.click(toggle);
    await waitFor(() => expect(toggle.getAttribute('aria-checked') === 'true').toBe(true));
    expect(native.backend.config.replayEnabled).toBe(true);
    expect(native.callsFor('config.update').at(-1)?.input).toEqual({
      replayEnabled: true,
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('录制开始后显示预览')).toBeTruthy();
    expect(screen.queryByText('自动录制未开启')).toBeNull();

    toggle.focus();
    await user.keyboard(' ');
    await waitFor(() => expect(toggle.getAttribute('aria-checked') === 'true').toBe(false));
    expect(native.backend.config.replayEnabled).toBe(false);
    expect(screen.queryByRole('dialog')).toBeNull();

    await user.click(screen.getByRole('button', { name: '录像设置' }));
    const dialog = within(await screen.findByRole('dialog', { name: '录像设置' }));
    const saves = native.callsFor('config.update').length;
    await user.click(dialog.getByText('自动录制'));
    expect(native.callsFor('config.update')).toHaveLength(saves);
    expect(native.backend.config.replayEnabled).toBe(false);
  });

  it.each([
    { enabled: false, phase: 'idle', message: '自动录制未开启' },
    { enabled: true, phase: 'idle', message: '录制开始后显示预览' },
    { enabled: true, phase: 'starting', message: '等待预览画面' },
    { enabled: true, phase: 'recording', message: '等待预览画面' },
    { enabled: false, phase: 'stopping', message: '保存中' },
    { enabled: true, phase: 'error', message: '预览暂不可用' },
  ] as const)(
    'shows the correct preview for $phase with auto-record $enabled',
    async ({ enabled, phase, message }) => {
      const initial = bootstrapForApp();
      initial.config.replayEnabled = enabled;
      initial.recording.phase = phase;
      const native = nativeFixture(initial);
      render(<ReplaysPanel />, { wrapper: wrapper(native.api) });
      await screen.findByRole('switch', { name: '自动录制' });
      const preview = document.querySelector('.recording-preview-media') as HTMLElement;
      expect(within(preview).getByText(message)).toBeTruthy();
    },
  );
});

describe('recording settings automatic saving', () => {
  async function open(native: ReturnType<typeof nativeFixture>) {
    history.replaceState(null, '', '#replays');
    renderApp(native.api);
    fireEvent.click(await screen.findByRole('button', { name: '录像设置' }));
    return within(await screen.findByRole('dialog', { name: '录像设置' }));
  }

  it('locks folder controls in open settings, discards an unfinished edit and ignores a late folder picker', async () => {
    const picker = deferred<string>();
    const initial = bootstrapForApp();
    initial.config.replaySaveDir = 'A:/Recordings';
    const native = nativeFixture(initial, {
      'directory.select': () => picker.promise,
      'displays.thumbnail': () => null,
    });
    const dialog = await open(native);
    const input = dialog.getByRole('textbox', { name: '保存目录' }) as HTMLInputElement;
    const select = dialog.getByRole('button', { name: '选择' });
    const migrate = dialog.getByRole('switch', { name: '更换目录时迁移已有录像' });
    fireEvent.click(select);
    fireEvent.change(input, { target: { value: 'B:/Incomplete' } });
    const phase = (phase: Bootstrap['recording']['phase']) =>
      act(() =>
        native.emit({
          type: 'recording',
          recording: { ...native.backend.recording, phase },
          revision: native.backend.revision + 1,
        }),
      );
    for (const status of ['starting', 'recording', 'stopping'] as const) {
      phase(status);
      expect(input.value).toBe(initial.config.replaySaveDir);
      for (const control of [input, select, migrate])
        expect(control.hasAttribute('disabled')).toBe(true);
    }
    phase('idle');
    await act(async () => picker.resolve('B:/Stale'));
    for (const control of [input, select, migrate])
      expect(control.hasAttribute('disabled')).toBe(false);
    fireEvent.click(dialog.getByRole('button', { name: '关闭' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(
      native.calls.filter(({ method }) => method === 'config.update' || method === 'replays.move'),
    ).toEqual([]);
  });

  it('does not migrate when recording starts during a folder lookup and can retry afterwards', async () => {
    const info = deferred<RpcOutputs['replays.directory']>();
    const native = nativeFixture(bootstrapForApp(), {
      'replays.directory': () => info.promise,
      'replays.move': () => ({ moved: 1, failed: [] }),
      'displays.thumbnail': () => null,
    });
    const dialog = await open(native);
    fireEvent.click(dialog.getByRole('switch', { name: '更换目录时迁移已有录像' }));
    const input = dialog.getByRole('textbox', { name: '保存目录' });
    fireEvent.change(input, { target: { value: 'B:/Recordings' } });
    fireEvent.blur(input);
    await waitFor(() =>
      expect(native.calls.some(({ method }) => method === 'replays.directory')).toBe(true),
    );
    act(() =>
      native.emit({
        type: 'recording',
        recording: { ...native.backend.recording, phase: 'starting' },
        revision: native.backend.revision + 1,
      }),
    );
    await act(async () => info.resolve({ dir: 'A:/Recordings', count: 1 }));
    expect(
      native.calls.filter(({ method }) => method === 'config.update' || method === 'replays.move'),
    ).toEqual([]);
    act(() =>
      native.emit({
        type: 'recording',
        recording: { ...native.backend.recording, phase: 'error' },
        revision: native.backend.revision + 1,
      }),
    );
    fireEvent.click(dialog.getByRole('button', { name: '重试保存' }));
    await waitFor(() => expect(native.backend.config.replaySaveDir).toBe('B:/Recordings'));
  });

  it('saves display and audio choices and restores automatic display selection', async () => {
    const native = nativeFixture(bootstrapForApp(), {
      'displays.list': () => [{ id: 'screen:1:0', label: 'Display 2', thumbnail: '' }],
      'displays.thumbnail': () => null,
    });
    const dialog = await open(native);
    const user = userEvent.setup();
    const display = dialog.getByRole('combobox', { name: '显示器' });
    await user.click(display);
    await user.click(screen.getByRole('option', { name: 'Display 2' }));
    await waitFor(() => expect(native.backend.config.replayDisplayId).toBe('screen:1:0'));
    await user.click(display);
    await user.click(screen.getByRole('option', { name: '自动选择开录时鼠标所在的屏幕' }));
    await waitFor(() => expect(native.backend.config.replayDisplayId).toBe(''));
    await user.click(dialog.getByRole('combobox', { name: '系统声音' }));
    await user.click(screen.getByRole('option', { name: '关闭声音' }));
    await waitFor(() => expect(native.backend.config.replayAudio).toBe('off'));
    expect(dialog.getByRole('switch', { name: /录制麦克风/ }).hasAttribute('disabled')).toBe(true);
  });

  it('starts at the new minimums and saves the highest resolution, frame rate and quality score', async () => {
    const initial = bootstrapForApp();
    Object.assign(initial.config, { replayQuality: 720, replayFps: 30, replayQualityScore: 20 });
    const native = nativeFixture(initial, { 'displays.thumbnail': () => null });
    const dialog = await open(native);
    const quality = dialog.getByRole('slider', { name: '分辨率' });
    const fps = dialog.getByRole('slider', { name: '帧率' });
    const bitrate = dialog.getByRole('slider', { name: '质量分数' });
    expect(quality.getAttribute('aria-valuetext')).toBe('720p');
    expect(fps.getAttribute('min')).toBe('30');
    expect(fps.getAttribute('max')).toBe('120');
    expect(bitrate.getAttribute('min')).toBe('1');
    expect(bitrate.getAttribute('max')).toBe('51');
    fireEvent.keyDown(fps, { key: 'ArrowRight' });
    expect((fps as HTMLInputElement).value).toBe('40');
    for (const slider of [quality, fps, bitrate]) fireEvent.keyDown(slider, { key: 'End' });
    fireEvent.click(dialog.getByRole('button', { name: '关闭' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(native.backend.config).toMatchObject({
      replayQuality: 2160,
      replayFps: 120,
      replayQualityScore: 51,
    });
    fireEvent.click(screen.getByRole('button', { name: '录像设置' }));
    const reopened = within(await screen.findByRole('dialog', { name: '录像设置' }));
    expect(reopened.getByRole('slider', { name: '分辨率' }).getAttribute('aria-valuetext')).toBe(
      '2160p',
    );
    expect((reopened.getByRole('slider', { name: '帧率' }) as HTMLInputElement).value).toBe('120');
    expect((reopened.getByRole('slider', { name: '质量分数' }) as HTMLInputElement).value).toBe(
      '51',
    );
  });

  it('opens recording settings as a sidebar tab and preserves pending changes when leaving it', async () => {
    history.replaceState(null, '', '#settings/recording');
    const native = nativeFixture(bootstrapForApp(), { 'displays.thumbnail': () => null });
    renderApp(native.api);
    const panel = within(await screen.findByRole('tabpanel', { name: '录像设置' }));
    expect(screen.getByRole('tab', { name: '录像设置' }).getAttribute('aria-selected')).toBe(
      'true',
    );
    expect(screen.getByRole('dialog', { name: '设置' })).toBeTruthy();
    const directory = panel.getByRole('textbox', { name: '保存目录' });
    const destination = 'F:\\Recordings';
    fireEvent.change(directory, { target: { value: destination } });
    fireEvent.keyDown(panel.getByRole('slider', { name: /帧率/ }), { key: 'Home' });
    for (let index = 0; index < 2; index++)
      fireEvent.keyDown(panel.getByRole('slider', { name: /帧率/ }), { key: 'ArrowRight' });
    fireEvent.click(screen.getByRole('tab', { name: '常规' }));
    await waitFor(() => expect(native.backend.config.replaySaveDir).toBe(destination));
    expect(native.backend.config.replayFps).toBe(50);
    expect(screen.queryByRole('button', { name: '录像设置' })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: '录像设置' }));
    expect(location.hash).toBe('#settings/recording');
    expect((screen.getByRole('textbox', { name: '保存目录' }) as HTMLInputElement).value).toBe(
      destination,
    );
  });

  it('autosaves controls and flushes the latest slider value before starting a recording test', async () => {
    const initial = bootstrapForApp();
    const saving = deferred<RpcOutputs['config.update']>();
    let config = initial.config;
    let saves = 0;
    const native = nativeFixture(initial, {
      'displays.thumbnail': () => null,
      'config.update': async (patch) => {
        config = configSchema.parse({ ...config, ...patch });
        if (++saves === 1) return saving.promise;
        return config;
      },
      'replays.test': () => {
        expect(config.replayFps).toBe(120);
        return null;
      },
    });
    const dialog = await open(native);
    expect(dialog.queryByRole('button', { name: '保存' })).toBeNull();
    expect(dialog.queryByRole('button', { name: '取消' })).toBeNull();
    fireEvent.keyDown(dialog.getByRole('slider', { name: /帧率/ }), { key: 'Home' });
    for (let index = 0; index < 2; index++)
      fireEvent.keyDown(dialog.getByRole('slider', { name: /帧率/ }), { key: 'ArrowRight' });
    fireEvent.click(dialog.getByRole('button', { name: '录制 60 秒测试' }));
    await waitFor(() => expect(saves).toBe(1));
    expect(native.calls.some((call) => call.method === 'replays.test')).toBe(false);
    fireEvent.keyDown(dialog.getByRole('slider', { name: /帧率/ }), { key: 'End' });
    await act(async () => saving.resolve(config));
    await waitFor(() => expect(native.callsFor('replays.test')).toHaveLength(1));
    expect(saves).toBe(2);
    expect(dialog.queryByText('已自动保存')).toBeNull();
    fireEvent.click(dialog.getByRole('switch', { name: '自动录制' }));
    await waitFor(() => expect(config.replayEnabled).toBe(!initial.config.replayEnabled));
  });

  it('keeps the original folder after a failed migration and retries before saving the new folder', async () => {
    const initial = bootstrapForApp();
    const destination = 'D:\\Recordings';
    let attempts = 0;
    const native = nativeFixture(initial, {
      'displays.thumbnail': () => null,
      'replays.move': () => ({ moved: 0, failed: ++attempts === 1 ? ['match.webm'] : [] }),
    });
    const dialog = await open(native);
    fireEvent.click(dialog.getByRole('switch', { name: '更换目录时迁移已有录像' }));
    const directory = dialog.getByRole('textbox', { name: '保存目录' });
    fireEvent.change(directory, { target: { value: destination } });
    expect(native.calls.some((call) => call.method === 'replays.move')).toBe(false);
    fireEvent.blur(directory);
    await dialog.findByRole('button', { name: '重试保存' });
    expect(native.backend.config.replaySaveDir).toBe(initial.config.replaySaveDir);
    expect(native.calls.some((call) => call.method === 'config.update')).toBe(false);
    expect((directory as HTMLInputElement).value).toBe(destination);
    fireEvent.click(dialog.getByRole('button', { name: '重试保存' }));
    await waitFor(() => expect(native.backend.config.replaySaveDir).toBe(destination));
    expect(attempts).toBe(2);
    expect(
      native.calls
        .filter((call) => ['replays.move', 'config.update'].includes(call.method))
        .map((call) => call.method),
    ).toEqual(['replays.move', 'replays.move', 'config.update']);
  });

  it('keeps the dialog open when closing cannot save and flushes the directory on retry', async () => {
    let fail = true;
    const initial = bootstrapForApp();
    const native = nativeFixture(initial, {
      'displays.thumbnail': () => null,
      'config.update': (patch) => {
        if (fail) throw new Error('Disk unavailable');
        return configSchema.parse({ ...initial.config, ...patch });
      },
    });
    const dialog = await open(native);
    const destination = 'E:\\Recordings';
    fireEvent.change(dialog.getByRole('textbox', { name: '保存目录' }), {
      target: { value: destination },
    });
    fireEvent.click(dialog.getByRole('button', { name: '关闭' }));
    await dialog.findByText('Disk unavailable');
    expect(screen.getByRole('dialog', { name: '录像设置' })).toBeTruthy();
    fail = false;
    fireEvent.click(dialog.getByRole('button', { name: '关闭' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(native.callsFor('config.update').at(-1)?.input).toEqual({
      replaySaveDir: destination,
    });
  });
});
