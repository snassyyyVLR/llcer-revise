"use client";

import { useEffect, useState } from "react";
import Script from "next/script";

declare global {
  interface Window {
    kofiWidgetOverlay?: {
      draw: (pageId: string, config: Record<string, string>, containerId?: string) => void;
    };
  }
}

/** Dedicated container rendered by the app layout; globals.css moves the widget inside the sidebar area. */
export const KOFI_SLOT_ID = "kofi-support-slot";
const KOFI_PAGE_ID = "snassyyy";

function drawKofiWidget() {
  if (typeof window === "undefined" || !window.kofiWidgetOverlay) return;
  const slot = document.getElementById(KOFI_SLOT_ID);
  if (!slot || slot.dataset.kofiDrawn === "1") return;
  slot.dataset.kofiDrawn = "1";
  window.kofiWidgetOverlay.draw(
    KOFI_PAGE_ID,
    {
      type: "floating-chat",
      "floating-chat.donateButton.text": "Support me",
      "floating-chat.donateButton.background-color": "#00b9fe",
      "floating-chat.donateButton.text-color": "#fff",
    },
    KOFI_SLOT_ID
  );
}

/**
 * Ko-fi "Support me" button.
 * Loaded after hydration (never blocks rendering) and only on desktop; on mobile a plain link is
 * shown in the page footer instead, so the floating widget can never cover the bottom navigation.
 */
export default function KofiWidget() {
  const [desktop, setDesktop] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    const update = () => setDesktop(mq.matches);
    update();
    mq.addEventListener?.("change", update);
    return () => mq.removeEventListener?.("change", update);
  }, []);

  if (!desktop) return null;

  return (
    <Script
      id="kofi-overlay-widget"
      src="https://storage.ko-fi.com/cdn/scripts/overlay-widget.js"
      strategy="afterInteractive"
      onLoad={drawKofiWidget}
      onReady={drawKofiWidget}
    />
  );
}
