import { api } from './api.js';

// This device's push notification state, for Settings. Browsers only allow
// push on https; an iPhone only from the app added to the Home Screen.

const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.userAgent));

// 'insecure' | 'ios-browser' | 'unsupported' | 'blocked' | 'off' | 'on'
export async function pushStatus() {
  if (!window.isSecureContext) return 'insecure';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    return isIos() ? 'ios-browser' : 'unsupported';
  }
  if (Notification.permission === 'denied') return 'blocked';
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = reg && (await reg.pushManager.getSubscription());
  return sub && Notification.permission === 'granted' ? 'on' : 'off';
}

function keyBytes(base64url) {
  const pad = '='.repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

const sameBytes = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

// Must run from a tap: browsers only ask for permission in response to one.
export async function turnOnPush() {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission === 'denied' ? 'blocked' : 'off';
  const reg = await navigator.serviceWorker.ready;
  const { key } = await api.pushPublicKey();
  let sub = await reg.pushManager.getSubscription();
  // A subscription made with a different server key can't be reused.
  const current = sub?.options?.applicationServerKey;
  if (sub && current && !sameBytes(new Uint8Array(current), keyBytes(key))) {
    await sub.unsubscribe();
    sub = null;
  }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
  await api.savePushSubscription(sub.toJSON());
  return 'on';
}

export async function turnOffPush() {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = reg && (await reg.pushManager.getSubscription());
  if (sub) {
    await api.deletePushSubscription(sub.endpoint).catch(() => {});
    await sub.unsubscribe();
  }
  return 'off';
}

export async function sendTestPush() {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = reg && (await reg.pushManager.getSubscription());
  if (!sub) throw new Error('Notifications are off on this device');
  // Re-save first: the server may have dropped it, or the browser renewed it.
  await api.savePushSubscription(sub.toJSON());
  return api.testPush(sub.endpoint);
}
