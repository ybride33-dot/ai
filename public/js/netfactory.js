// Chooses the transport: live Socket.IO server, or an in-page match simulation
// for static hosting (GitHub Pages) where no Node server is available.
import { Net } from './net.js';

export function isStaticHost() {
  try {
    if (window.IRONVEIL_STATIC === true) return true;
    if (location.protocol === 'file:') return true;
    return new URLSearchParams(location.search).has('offline');
  } catch {
    return false;
  }
}

export async function makeNet() {
  if (!isStaticHost()) return new Net();
  const { LocalNet } = await import('./localnet.js');
  return new LocalNet();
}
