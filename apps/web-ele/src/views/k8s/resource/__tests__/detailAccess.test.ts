import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { monitorDetailAccess } from '../detailAccess';

function setup() {
  const check = vi
    .fn<() => Promise<string | undefined>>()
    .mockResolvedValue('uid-1');
  const onMask = vi.fn();
  const session = vi.fn<() => Promise<boolean>>().mockResolvedValue(true);
  const onDenied = vi.fn();
  const monitor = monitorDetailAccess({
    check,
    onDenied,
    onMask,
    session,
    uid: 'uid-1',
  });
  return { check, monitor, onDenied, onMask, session };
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

  it.each(['missing', 'stale'])(
    'does not read the resource with a %s session',
    async (reason) => {
      const { check, monitor, onDenied, session } = setup();
      if (reason === 'stale') {
        session.mockRejectedValueOnce(new Error('StaleLogin'));
      } else {
        session.mockResolvedValueOnce(false);
      }
      await monitor.verify();
      expect(onDenied).toHaveBeenCalledOnce();
      expect(check).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(session).toHaveBeenCalledOnce();
    },
  );

  it('never starts a read after disposal during session validation', async () => {
    const { check, monitor } = setup();
    const pending = monitor.verify();
    monitor.stop();
    await pending;
    expect(check).not.toHaveBeenCalled();
  });

  it('ignores a late response arriving after the page was hidden', async () => {
    const { monitor, onMask, onDenied } = setup();
    const pending = monitor.verify();
    await Promise.resolve();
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
    await Promise.resolve();
    monitor.stop();
    await pending;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(onMask).not.toHaveBeenCalled();
    expect(check).toHaveBeenCalledOnce();
  });
});
