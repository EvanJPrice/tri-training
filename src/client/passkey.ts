import { browserSupportsWebAuthn, startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { api } from './api.ts';

export const passkeysSupported = () => browserSupportsWebAuthn();

/** A friendly name for the passkey list, e.g. "Mac · Safari". */
function deviceName(): string {
  const ua = navigator.userAgent;
  const device = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Mac/.test(ua) ? 'Mac' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : 'Device';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  return `${device} · ${browser}`;
}

export async function createPasskey(setupToken?: string): Promise<void> {
  const optionsJSON = (await api.passkeyRegisterOptions(setupToken)) as Parameters<typeof startRegistration>[0]['optionsJSON'];
  const response = await startRegistration({ optionsJSON });
  await api.passkeyRegisterVerify(response, deviceName(), setupToken);
}

export async function signInWithPasskey(): Promise<void> {
  const optionsJSON = (await api.passkeyLoginOptions()) as Parameters<typeof startAuthentication>[0]['optionsJSON'];
  const response = await startAuthentication({ optionsJSON });
  await api.passkeyLoginVerify(response);
}

/** Turns WebAuthn errors into plain words. */
export function passkeyError(e: unknown): string {
  const name = (e as { name?: string })?.name;
  if (name === 'NotAllowedError') return 'Cancelled, or the passkey prompt timed out. Try again.';
  if (name === 'InvalidStateError') return 'This device already has a passkey for this site.';
  return (e as Error)?.message ?? String(e);
}
