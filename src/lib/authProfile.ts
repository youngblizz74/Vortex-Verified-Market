import { slugifyId } from './format';
import type { UserPrivate } from '../types/marketplace';

export interface ProvisionalAuthUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  emailVerified: boolean;
}

export function buildProvisionalUserProfile(
  user: ProvisionalAuthUser,
  displayNameOverride?: string
): UserPrivate {
  const email = (user.email || `${user.uid}@local.user`).slice(0, 200);
  const baseName =
    (displayNameOverride || user.displayName || email.split('@')[0] || 'Member').trim() ||
    'Member';
  const rawSlug = slugifyId(baseName).slice(0, 28);
  const username =
    rawSlug.length >= 2 ? rawSlug : `${rawSlug || 'member'}_vtx`.slice(0, 28);
  const rawPhoto = (user.photoURL || '').trim();
  const photoURL =
    rawPhoto.length <= 500 &&
    (rawPhoto.startsWith('https://') || rawPhoto.startsWith('http://'))
      ? rawPhoto
      : '';

  return {
    uid: user.uid,
    email,
    username,
    displayName: baseName.slice(0, 80),
    photoURL,
    bio: '',
    role: 'user',
    emailVerified: Boolean(user.emailVerified),
    notifReleases: true,
    notifUpdates: true,
    notifAnnouncements: true,
  };
}
