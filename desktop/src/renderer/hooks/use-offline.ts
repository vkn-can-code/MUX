import { useCallback, useEffect, useState } from "react";

/** Network status (from the OS via Chromium) plus the user's offline-mode setting. */
export function useOffline() {
  const [online, setOnline] = useState(() => navigator.onLine);
  const [offlineMode, setOfflineModeState] = useState(false);

  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    let cancelled = false;
    void window.app.offlineMode.get().then((v) => {
      if (!cancelled) setOfflineModeState(v);
    });
    const unsubscribe = window.app.offlineMode.onChange(setOfflineModeState);
    return () => {
      cancelled = true;
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
      unsubscribe();
    };
  }, []);

  const setOfflineMode = useCallback((enabled: boolean) => {
    setOfflineModeState(enabled);
    void window.app.offlineMode.set(enabled);
  }, []);

  return { online, offlineMode, setOfflineMode };
}
