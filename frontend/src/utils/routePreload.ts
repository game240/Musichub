export function isAuthenticatedRoutePath(pathname: string): boolean {
  const path = pathname.toLowerCase();
  return (
    path === '/library' ||
    path === '/tracks' ||
    path === '/admin' ||
    path === '/admin/users' ||
    /^\/playlists\/\d+\/?$/.test(path)
  );
}

export function preloadPostLoginChunks(): void {
  void import('../components/pages/home/HomePage');
  void import('../components/pages/player/GlobalPlayer');
}

export function preloadRouteChunksForPath(pathname: string): void {
  const path = pathname.toLowerCase();
  if (path === '/library' || path === '/tracks') {
    void import('../components/pages/library/LibraryPage');
  } else if (/^\/playlists\/\d+\/?$/.test(path)) {
    void import('../components/pages/playlists/detail/PlaylistDetailPage');
  } else if (path === '/' || path === '') {
    void import('../components/pages/home/HomePage');
  }
  void import('../components/pages/player/GlobalPlayer');
}
