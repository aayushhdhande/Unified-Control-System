import type { HostProfile } from '../types';

const PROFILES_KEY = 'ucs_host_profiles';
const ACTIVE_PROFILE_KEY = 'ucs_active_profile';

export function loadHostProfiles(): HostProfile[] {
  try {
    const raw = JSON.parse(localStorage.getItem(PROFILES_KEY) || '[]');
    if (!Array.isArray(raw)) return [];
    return raw.filter((p) => p && typeof p.id === 'string' && typeof p.url === 'string');
  } catch {
    return [];
  }
}

export function saveHostProfiles(list: HostProfile[]) {
  try {
    localStorage.setItem(PROFILES_KEY, JSON.stringify(list.slice(0, 12)));
  } catch {
    // Ignore storage errors
  }
}

export function upsertHostProfile(profile: HostProfile): HostProfile[] {
  const existing = loadHostProfiles();
  const cleanUrl = profile.url.trim().replace(/\/+$/, '');
  const idx = existing.findIndex((p) => p.id === profile.id || p.url === cleanUrl);
  const nextItem: HostProfile = { ...profile, url: cleanUrl };
  const next = idx >= 0
    ? existing.map((p, i) => (i === idx ? nextItem : p))
    : [...existing, nextItem];
  saveHostProfiles(next);
  return next;
}

export function deleteHostProfile(id: string): HostProfile[] {
  const next = loadHostProfiles().filter((p) => p.id !== id);
  saveHostProfiles(next);
  return next;
}

export function getActiveProfileId(): string {
  try {
    return localStorage.getItem(ACTIVE_PROFILE_KEY) || '';
  } catch {
    return '';
  }
}

export function setActiveProfileId(id: string) {
  try {
    if (id) localStorage.setItem(ACTIVE_PROFILE_KEY, id);
    else localStorage.removeItem(ACTIVE_PROFILE_KEY);
  } catch {
    // Ignore storage errors
  }
}
