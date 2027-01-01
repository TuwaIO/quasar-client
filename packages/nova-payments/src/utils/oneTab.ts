/**
 * Runs something in one tab of the browser at a time: a tab that is busy with the same name keeps the others from it, until it
 * is done or closed (Web Locks). A browser that gives no locks (a page without https, a sandboxed frame, an old browser)
 * runs it all the same.
 *
 * @param name - What only one tab may do.
 * @param run - What to do.
 * @returns Whether it ran: `false` while another tab, or another part of this one, holds the name.
 * @internal
 */
export async function inOneTab(name: string, run: () => Promise<unknown>): Promise<boolean> {
  let started = false;
  const start = async () => {
    started = true;
    await run();
    return true;
  };
  try {
    const locks = (globalThis as { navigator?: { locks?: LockManager } }).navigator?.locks;
    if (!locks) return await start();
    return await locks.request(name, { ifAvailable: true }, async (lock) => (lock ? await start() : false));
  } catch (error) {
    if (started) throw error;
    return start();
  }
}
