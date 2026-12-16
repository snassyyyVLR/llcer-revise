"use client";

import { useEffect, useMemo, useState } from "react";
import { subscribeAnnouncements } from "@/lib/store";
import { ANNOUNCEMENT_LEVELS, ANNOUNCEMENT_MAX_VISIBLE } from "@/lib/constants";
import { Icon } from "@/components/ui";
import { cn } from "@/lib/utils";
import type { Announcement, AnnouncementLevel } from "@/lib/types";

// Dismiss state lives in localStorage, keyed by announcement id + updatedAt so that
// editing an announcement re-shows it to students who had hidden it.
const DISMISS_KEY = "llcer-announcements-dismissed";

export const ANNOUNCEMENT_LEVEL_RANK: Record<AnnouncementLevel, number> = { critique: 0, moyen: 1, info: 2 };

export const ANNOUNCEMENT_LEVEL_STYLES: Record<
  AnnouncementLevel,
  { wrap: string; icon: string; iconClass: string; badge: string; badgeTone: "blue" | "amber" | "red" }
> = {
  info: {
    wrap: "border-blue-300 bg-blue-50 text-blue-900",
    icon: "info",
    iconClass: "text-blue-600",
    badge: "bg-blue-100 text-blue-800",
    badgeTone: "blue",
  },
  moyen: {
    wrap: "border-amber-300 bg-amber-50 text-amber-900",
    icon: "alert",
    iconClass: "text-amber-600",
    badge: "bg-amber-100 text-amber-800",
    badgeTone: "amber",
  },
  critique: {
    wrap: "border-red-300 bg-red-50 text-red-900",
    icon: "alert",
    iconClass: "text-red-600",
    badge: "bg-red-100 text-red-800",
    badgeTone: "red",
  },
};

export function announcementLevelLabel(level: AnnouncementLevel): string {
  return ANNOUNCEMENT_LEVELS.find((l) => l.id === level)?.label ?? level;
}

function readDismissed(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(DISMISS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

/** One rendered announcement — shared by the site banner and the admin panel preview. */
export function AnnouncementItem({ ann, onDismiss }: { ann: Announcement; onDismiss?: (a: Announcement) => void }) {
  const s = ANNOUNCEMENT_LEVEL_STYLES[ann.level];
  const dismissible = ann.level !== "critique";
  const meta =
    `Publié par ${ann.createdByName} · le ${new Date(ann.createdAt).toLocaleDateString("fr-FR")}` +
    (ann.expiresAt != null ? ` · affiché jusqu'au ${new Date(ann.expiresAt).toLocaleDateString("fr-FR")}` : "") +
    (dismissible ? "" : " · non masquable");
  return (
    <div className={cn("flex items-start gap-3 rounded-xl border px-4 py-3", s.wrap)} role="status">
      <Icon name={s.icon} size={20} className={cn("mt-0.5", s.iconClass)} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide", s.badge)}>
            {announcementLevelLabel(ann.level)}
          </span>
          <p className="text-sm font-semibold">{ann.title}</p>
        </div>
        {ann.body && <p className="mt-1 whitespace-pre-line text-[13px] leading-relaxed opacity-90">{ann.body}</p>}
        <p className="mt-1 text-[11px] opacity-70">{meta}</p>
      </div>
      {dismissible && onDismiss && (
        <button
          onClick={() => onDismiss(ann)}
          aria-label={`Masquer l'annonce : ${ann.title}`}
          className="rounded-lg p-1 opacity-60 transition hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current"
        >
          <Icon name="x" size={16} />
        </button>
      )}
    </div>
  );
}

/** Site-wide banner: live active announcements, most critical first, capped at 3. */
export default function AnnouncementBanner() {
  const [announcements, setAnnouncements] = useState<Announcement[] | null>(null);
  const [dismissed, setDismissed] = useState<Record<string, boolean>>({});
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => subscribeAnnouncements(setAnnouncements), []);
  useEffect(() => setDismissed(readDismissed()), []);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const visible = useMemo(() => {
    return (announcements ?? [])
      .filter((a) => a.active && (a.expiresAt == null || a.expiresAt > now))
      .filter((a) => a.level === "critique" || !dismissed[`${a.id}:${a.updatedAt}`])
      .sort((a, b) => ANNOUNCEMENT_LEVEL_RANK[a.level] - ANNOUNCEMENT_LEVEL_RANK[b.level] || b.createdAt - a.createdAt)
      .slice(0, ANNOUNCEMENT_MAX_VISIBLE);
  }, [announcements, dismissed, now]);

  const dismiss = (a: Announcement) => {
    const next = { ...dismissed, [`${a.id}:${a.updatedAt}`]: true };
    setDismissed(next);
    try {
      localStorage.setItem(DISMISS_KEY, JSON.stringify(next));
    } catch {
      // stockage indisponible : l'annonce réapparaîtra au prochain rechargement
    }
  };

  if (!announcements || visible.length === 0) return null;

  return (
    <div className="mb-4 space-y-2" aria-label="Annonces de l'administration">
      {visible.map((a) => (
        <AnnouncementItem key={a.id} ann={a} onDismiss={dismiss} />
      ))}
    </div>
  );
}
