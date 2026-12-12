// portal#3132: the REAL ImpersonationBanner, mounted in real Chromium by
// scripts/test-impersonation-banner-layout.mjs. Synthetic names only.
import { mount, unmount } from 'svelte';
import Banner from '../../components/ImpersonationBanner.svelte';

export function mountBanner(target: HTMLElement, targetName: string, expiresInMs: number) {
  const component = mount(Banner as never, { target, props: { targetName, expiresAt: Date.now() + expiresInMs } as never });
  return () => unmount(component);
}
