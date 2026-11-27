import { lazy, Suspense } from 'react';
import { Ocean } from './components/Ocean.tsx';
import { ToastProvider } from './components/Toast.tsx';
import { useKeyboardInset } from './hooks/useDevice.ts';
import { useRoute } from './router.ts';
import { Home } from './screens/Home.tsx';
import { RoomScreen } from './screens/RoomScreen.tsx';

const Admin = lazy(() => import('./screens/Admin.tsx'));

export function App() {
  const route = useRoute();
  useKeyboardInset();
  return (
    <ToastProvider>
      <Ocean />
      <div className="relative z-10">
        {route.name === 'home' && <Home />}
        {route.name === 'room' && <RoomScreen key={route.code} code={route.code} />}
        {route.name === 'admin' && (
          <Suspense fallback={null}>
            <Admin />
          </Suspense>
        )}
        {route.name === 'not_found' && <Home />}
      </div>
    </ToastProvider>
  );
}
