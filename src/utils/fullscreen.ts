import { useCallback, useEffect, useState } from 'react';

interface VendorDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}

interface VendorElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

export function getNativeFullscreenElement(): Element | null {
  if (typeof document === 'undefined') return null;
  const doc = document as VendorDocument;
  return doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
}

export async function requestNativeFullscreen(el: HTMLElement): Promise<boolean> {
  if (typeof document === 'undefined' || !el) return false;
  const target = el as VendorElement;
  try {
    if (typeof target.requestFullscreen === 'function') {
      await target.requestFullscreen();
      return true;
    }
    if (typeof target.webkitRequestFullscreen === 'function') {
      await target.webkitRequestFullscreen();
      return true;
    }
  } catch {
    // Expected in iOS Safari or restricted preview iframes — callers use CSS fullscreen fallback
  }
  return false;
}

export async function exitNativeFullscreen(): Promise<void> {
  if (typeof document === 'undefined') return;
  const doc = document as VendorDocument;
  try {
    if (doc.fullscreenElement && typeof doc.exitFullscreen === 'function') {
      await doc.exitFullscreen();
    } else if (doc.webkitFullscreenElement && typeof doc.webkitExitFullscreen === 'function') {
      await doc.webkitExitFullscreen();
    }
  } catch {
    // Ignore errors when fullscreen was already dismissed
  }
}

export function useFullscreenState() {
  const [isNativeFullscreen, setIsNativeFullscreen] = useState<boolean>(() =>
    Boolean(getNativeFullscreenElement())
  );

  useEffect(() => {
    const onChange = () => {
      setIsNativeFullscreen(Boolean(getNativeFullscreenElement()));
    };
    document.addEventListener('fullscreenchange', onChange);
    document.addEventListener('webkitfullscreenchange', onChange);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      document.removeEventListener('webkitfullscreenchange', onChange);
    };
  }, []);

  const toggleDocumentFullscreen = useCallback(async () => {
    if (getNativeFullscreenElement()) {
      await exitNativeFullscreen();
      return false;
    }
    return requestNativeFullscreen(document.documentElement);
  }, []);

  return { isNativeFullscreen, toggleDocumentFullscreen };
}
