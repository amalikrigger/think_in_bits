import { useEffect, useState } from "react";

// The projector tab in fullscreen hides the browser's address bar and tabs from the class.
// Feature-detected: an iPad's Safari has no element fullscreen, and there the button hides.

export const fullscreenSupported = (): boolean => typeof document !== "undefined" && document.fullscreenEnabled === true;

/** Enters fullscreen, or leaves it. Never throws: a refused request (no user gesture) just does nothing. */
export function toggleFullscreen(): void {
  if (!fullscreenSupported()) return;
  const request = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
  void request?.catch(() => undefined);
}

/** Whether the page is fullscreen now, kept in step with Esc and the browser's own controls. */
export function useIsFullscreen(): boolean {
  const [isFullscreen, setIsFullscreen] = useState(() => typeof document !== "undefined" && document.fullscreenElement != null);
  useEffect(() => {
    const onChange = () => setIsFullscreen(document.fullscreenElement != null);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  return isFullscreen;
}
