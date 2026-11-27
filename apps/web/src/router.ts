import { useEffect, useState } from 'react';

export type Route =
  | { name: 'home'; joinCode?: string }
  | { name: 'room'; code: string }
  | { name: 'admin' }
  | { name: 'not_found' };

export function parseRoute(pathname: string): Route {
  if (pathname === '/' || pathname === '') return { name: 'home' };
  const room = pathname.match(/^\/r\/([A-Za-z]{4})\/?$/);
  if (room) return { name: 'room', code: room[1]!.toUpperCase() };
  if (pathname.startsWith('/admin')) return { name: 'admin' };
  return { name: 'not_found' };
}

export function navigate(path: string, replace = false) {
  if (replace) history.replaceState(null, '', path);
  else history.pushState(null, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(location.pathname));
  useEffect(() => {
    const on = () => setRoute(parseRoute(location.pathname));
    window.addEventListener('popstate', on);
    return () => window.removeEventListener('popstate', on);
  }, []);
  return route;
}
