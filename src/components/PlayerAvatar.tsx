import { useEffect, useState } from 'react';
import { STITCH_AVATAR_URL } from '../types/carrom';

interface PlayerAvatarProps {
  src?: string;
  name: string;
  sizeClass?: string;
  className?: string;
  fallbackToStitch?: boolean;
}

export function PlayerAvatar({
  src,
  name,
  sizeClass = 'stitch-avatar-md',
  className = '',
  fallbackToStitch = false,
}: PlayerAvatarProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const resolvedSrc = src && src.trim().length > 0 ? src : fallbackToStitch ? STITCH_AVATAR_URL : '';

  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('') || 'CS';

  if (!resolvedSrc || failed) {
    return (
      <div
        className={`${sizeClass} rounded-full bg-light-surface-variant dark:bg-dark-surface-variant text-light-primary dark:text-dark-primary font-display font-bold flex items-center justify-center select-none shrink-0 ${className}`}
        aria-label={name}
      >
        <span className="text-label-md">{initials}</span>
      </div>
    );
  }

  return (
    <img
      src={resolvedSrc}
      alt={name}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${sizeClass} rounded-full object-cover shrink-0 ${className}`}
    />
  );
}
