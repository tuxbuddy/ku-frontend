/** Keep the mounted view only while the same Kubernetes object remains readable. */
export function monitorDetailAccess(options: {
  check: () => Promise<string | undefined>;
  onDenied: () => void;
  onMask: (masked: boolean) => void;
  session: () => Promise<boolean>;
  uid: string;
}) {
  let active = true;
  let generation = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function stop() {
    active = false;
    generation++;
    clearTimeout(timer);
  }

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(() => void verify(), 30_000);
  }

  function pause() {
    if (!active) return;
    generation++;
    clearTimeout(timer);
    options.onMask(true);
  }

  async function verify() {
    if (!active) return;
    clearTimeout(timer);
    const run = ++generation;
    let observed: string | undefined;
    try {
      const valid = await options.session();
      if (!active || run !== generation) return;
      if (valid) observed = await options.check();
    } catch {
      // An expired session, revoked grant or failed read cannot attest ownership.
    }
    if (!active || run !== generation) return;
    if (!observed || observed !== options.uid) {
      stop();
      options.onDenied();
      return;
    }
    options.onMask(false);
    schedule();
  }

  schedule();
  return { pause, stop, verify };
}
