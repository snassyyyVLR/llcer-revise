"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/contexts/auth";
import { subscribeMessages } from "@/lib/store";
import { READ_KEY_GLOBAL } from "@/lib/constants";
import { Avatar, Button, Card, Icon, Spinner } from "@/components/ui";
import AnnouncementBanner from "@/components/announcement-banner";
import KofiWidget, { KOFI_SLOT_ID } from "@/components/kofi-widget";
import { cn } from "@/lib/utils";
import type { ChatMessage } from "@/lib/types";

const NAV = [
  { href: "/groupes", label: "Mes groupes", icon: "home" },
  { href: "/categories", label: "Catégories", icon: "categories" },
  { href: "/chat-global", label: "Chat global", icon: "chat" },
  { href: "/mes-fiches", label: "Mes fiches", icon: "doc" },
  { href: "/profil", label: "Profil", icon: "user" },
];

function useGlobalUnread(): boolean {
  const { fbUser, profile } = useAuth();
  const [unread, setUnread] = useState(false);
  const readRef = useRef(0);
  const latestRef = useRef(0);

  useEffect(() => {
    readRef.current = profile?.readState?.[READ_KEY_GLOBAL] ?? 0;
    setUnread(latestRef.current > readRef.current);
  }, [profile?.readState]);

  useEffect(() => {
    if (!fbUser) return;
    const unsub = subscribeMessages("global", null, (msgs: ChatMessage[]) => {
      latestRef.current = msgs.length ? msgs[msgs.length - 1].createdAt : 0;
      setUnread(latestRef.current > readRef.current);
    });
    return unsub;
  }, [fbUser]);

  return unread;
}

function NavIcon({ item, active }: { item: (typeof NAV)[number]; active: boolean }) {
  return (
    <span className="relative">
      <Icon name={item.icon} size={20} />
    </span>
  );
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const { fbUser, profile, settings, loading, blockedMessage, dbError, isAdmin, isSuspended, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const globalUnread = useGlobalUnread();

  useEffect(() => {
    if (!loading && !fbUser) router.replace("/connexion");
  }, [fbUser, loading, router]);

  if (loading || !fbUser) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner size={26} className="text-accent" />
      </div>
    );
  }

  if (!profile) {
    if (dbError) {
      return (
        <div className="flex min-h-screen items-center justify-center px-4">
          <Card className="max-w-md p-6 text-center">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-amber-50 text-amber-600">
              <Icon name="info" size={24} />
            </div>
            <h1 className="text-lg font-bold text-ink">Base de données verrouillée</h1>
            <p className="mt-2 text-sm text-muted">{dbError}</p>
            <Button variant="secondary" className="mt-5" onClick={logout}>
              <Icon name="logout" size={16} /> Se déconnecter
            </Button>
          </Card>
        </div>
      );
    }
    return (
      <div className="flex min-h-screen items-center justify-center px-4">
        <Card className="max-w-sm p-6 text-center text-sm text-muted">Chargement du profil…</Card>
      </div>
    );
  }

  if (profile.status === "pending") {
    return (
      <div className="flex min-h-screen items-center justify-center px-4">
        <Card className="max-w-sm p-7 text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-amber-50 text-amber-600">
            <Icon name="clock" size={24} />
          </div>
          <h1 className="text-lg font-bold text-ink">Compte en attente</h1>
          <p className="mt-2 text-sm text-muted">
            Votre inscription sera validée par un administrateur. Vous recevrez l&apos;accès dès l&apos;approbation.
          </p>
          <Button variant="secondary" className="mt-5" onClick={logout}>
            <Icon name="logout" size={16} /> Se déconnecter
          </Button>
        </Card>
      </div>
    );
  }

  const isActiveLink = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  const siteName = settings.siteName;

  return (
    <div className="min-h-screen">
      {isSuspended && (
        <div className="bg-amber-50 px-4 py-2 text-center text-sm text-amber-900">
          Lecture seule : votre compte est suspendu par un administrateur.
        </div>
      )}

      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-line bg-surface md:flex">
        <Link href="/groupes" className="flex items-center gap-2.5 px-5 py-5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-white">
            <span className="text-sm font-bold">LR</span>
          </div>
          <span className="text-[15px] font-bold text-ink">{siteName}</span>
        </Link>
        <nav className="flex-1 space-y-1 px-3">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-accent/50",
                isActiveLink(item.href) ? "bg-accentsoft text-accent" : "text-slate-600 hover:bg-slate-100"
              )}
            >
              <span className="relative">
                <Icon name={item.icon} size={19} />
                {item.href === "/chat-global" && globalUnread && <span className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-danger" />}
              </span>
              {item.label}
            </Link>
          ))}
          {isAdmin && (
            <Link
              href="/admin"
              className={cn(
                "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-accent/50",
                isActiveLink("/admin") ? "bg-accentsoft text-accent" : "text-slate-600 hover:bg-slate-100"
              )}
            >
              <Icon name="shield" size={19} />
              Administration
            </Link>
          )}
        </nav>
        <div className="border-t border-line p-3">
          <Link href="/profil" className="flex items-center gap-2.5 rounded-xl px-2 py-2 hover:bg-slate-100">
            <Avatar id={profile.uid} name={profile.name} size={34} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-semibold text-ink">{profile.name}</p>
              <p className="truncate text-[11px] text-muted">{profile.email}</p>
            </div>
          </Link>
          <div className="mt-1 flex items-center justify-between px-2">
            <Link href="/confidentialite" className="text-[11px] text-muted hover:text-accent hover:underline">
              Confidentialité
            </Link>
            <Button variant="ghost" size="sm" onClick={logout} aria-label="Se déconnecter" title="Se déconnecter">
              <Icon name="logout" size={16} />
            </Button>
          </div>
        </div>
      </aside>

      {/* Mobile header */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-line bg-surface/95 px-4 py-3 backdrop-blur md:hidden">
        <Link href="/groupes" className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-white">
            <span className="text-xs font-bold">LR</span>
          </div>
          <span className="text-[15px] font-bold text-ink">{siteName}</span>
        </Link>
        <div className="flex items-center gap-1">
          {isAdmin && (
            <Link href="/admin" className="rounded-xl p-2 text-slate-600 hover:bg-slate-100" aria-label="Administration">
              <Icon name="shield" size={20} />
            </Link>
          )}
          <Link href="/profil" className="rounded-full p-0.5" aria-label="Profil">
            <Avatar id={profile.uid} name={profile.name} size={32} />
          </Link>
        </div>
      </header>

      {/* Content */}
      <main className="px-4 py-5 md:pl-64 md:pr-6">
        <AnnouncementBanner />
        {children}
        {/* Mobile: plain Ko-fi link in the page footer (the floating widget is desktop-only) */}
        <div className="mt-8 flex justify-center md:hidden">
          <a
            href="https://ko-fi.com/snassyyy"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white px-3.5 py-2 text-[12px] font-medium text-slate-600 shadow-sm transition-colors hover:border-accent hover:text-accent"
          >
            <Icon name="heart" size={14} className="text-rose-500" /> Soutenir LLCER Revise
          </a>
        </div>
      </main>

      {/* Mobile bottom nav */}
      <nav className="fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-surface/95 backdrop-blur md:hidden" aria-label="Navigation principale">
        {NAV.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className={cn(
              "relative flex flex-1 flex-col items-center gap-0.5 py-2 text-[10px] font-medium focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/50",
              isActiveLink(item.href) ? "text-accent" : "text-slate-500"
            )}
          >
            <NavIcon item={item} active={isActiveLink(item.href)} />
            {item.label}
            {item.href === "/chat-global" && globalUnread && <span className="absolute right-[22%] top-1 h-2 w-2 rounded-full bg-danger" />}
          </Link>
        ))}
      </nav>
      <div className="h-16 md:hidden" />

      {/* Desktop-only Ko-fi widget, positioned in the sidebar area by globals.css */}
      <div id={KOFI_SLOT_ID} className="kofi-slot" />
      <KofiWidget />
    </div>
  );
}
