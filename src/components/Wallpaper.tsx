import type { ThemeId } from '../types';

export function Wallpaper({ theme }: { theme: ThemeId }) {
  return <div className={`wallpaper wallpaper-${theme}`} aria-hidden="true" />;
}
