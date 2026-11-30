/** Notify on a slow refresh, but keep observing it so a late success clears the warning. */
export async function refreshWithDeadline(refresh: () => Promise<void>, onTimeout: () => void, timeoutMs = 10_000): Promise<boolean> {
  const timer = setTimeout(onTimeout, timeoutMs);
  try {
    await refresh();
    return true;
  } catch {
    // Do not log the exception: transport errors can contain request credentials.
    console.warn('The install page refresh failed.');
    return false;
  } finally {
    clearTimeout(timer);
  }
}
