import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { monitorDetailAccess } from '../detailAccess';

function setup() {
  const check = vi
    .fn<() => Promise<string | undefined>>()
    .mockResolvedValue('uid-1');
  const onMask = vi.fn();
  const onDenied = vi.fn();
  const monitor = monitorDetailAccess({
    check,
    onDenied,
    onMask,
    uid: 'uid-1',
  });
  return { check, monitor, onDenied, onMask };
}

describe('detail access', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps the view only for an unchanged UID and stops on a failed read', async () => {
    const { check, onDenied, onMask } = setup();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(onMask).toHaveBeenCalledWith(false);
    check.mockRejectedValueOnce(new Error('403'));
    await vi.advanceTimersByTimeAsync(90_000);
    expect(check).toHaveBeenCalledTimes(2);
    expect(onDenied).toHaveBeenCalledOnce();
  });

  it.each([undefined, '', 'replacement'])(
    'rejects an unverified or replaced UID %s',
    async (uid) => {
      const { check, monitor, onDenied, onMask } = setup();
      monitor.pause();
      expect(onMask).toHaveBeenLastCalledWith(true);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(check).not.toHaveBeenCalled();
      check.mockResolvedValueOnce(uid);
      await monitor.verify();
      expect(onDenied).toHaveBeenCalledOnce();
      expect(onMask).not.toHaveBeenCalledWith(false);
    },
  );

  it('ignores a late response arriving after the page was hidden', async () => {
    const { monitor, onMask, onDenied } = setup();
    const pending = monitor.verify();
    monitor.pause();
    await pending;
    expect(onMask).not.toHaveBeenCalledWith(false);
    expect(onDenied).not.toHaveBeenCalled();
    await monitor.verify();
    expect(onMask).toHaveBeenLastCalledWith(false);
  });

  it('cannot resurrect a disposed page or its timer', async () => {
    const { check, monitor, onMask } = setup();
    const pending = monitor.verify();
    monitor.stop();
    await pending;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(onMask).not.toHaveBeenCalled();
    expect(check).toHaveBeenCalledOnce();
  });
});
