"use client";

import { useState } from "react";
import Link from "next/link";
import { useAuth } from "@/contexts/auth";
import { EmptyState, PageHeader, Tabs } from "@/components/ui";
import { Icon } from "@/components/ui";
import UsersTab from "@/components/admin/users-tab";
import ContentTab from "@/components/admin/content-tab";
import StructureTab from "@/components/admin/structure-tab";
import AnnouncementsTab from "@/components/admin/announcements-tab";
import StatsTab from "@/components/admin/stats-tab";
import SettingsTab from "@/components/admin/settings-tab";
import AuditTab from "@/components/admin/audit-tab";

const TABS = [
  { id: "users", label: "Utilisateurs", icon: "users" },
  { id: "content", label: "Contenu", icon: "doc" },
  { id: "structure", label: "Structure", icon: "categories" },
  { id: "annonces", label: "Annonces", icon: "megaphone" },
  { id: "stats", label: "Statistiques", icon: "chart" },
  { id: "settings", label: "Paramètres", icon: "settings" },
  { id: "audit", label: "Journal", icon: "shield" },
];

export default function AdminPage() {
  const { profile, isAdmin } = useAuth();
  const [tab, setTab] = useState("users");

  if (!profile) return null;

  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-3xl">
        <PageHeader title="Administration" />
        <EmptyState
          icon="shield"
          title="Accès réservé"
          hint="Cette section est réservée aux administrateurs de la plateforme."
          action={
            <Link href="/groupes">
              <button className="rounded-xl bg-accent px-4 py-2 text-sm font-medium text-white">Retour à l&apos;accueil</button>
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="Administration" subtitle="Utilisateurs, contenu, structure, statistiques et réglages" />
      <div className="mb-5 overflow-x-auto">
        <div className="min-w-[640px]">
          <Tabs tabs={TABS} value={tab} onChange={setTab} />
        </div>
      </div>
      <div>
        {tab === "users" && <UsersTab />}
        {tab === "content" && <ContentTab />}
        {tab === "structure" && <StructureTab />}
        {tab === "annonces" && <AnnouncementsTab />}
        {tab === "stats" && <StatsTab />}
        {tab === "settings" && <SettingsTab />}
        {tab === "audit" && <AuditTab />}
      </div>
      <p className="mt-8 flex items-center gap-1.5 text-[11px] text-muted">
        <Icon name="shield" size={12} /> Toutes les actions d&apos;administration sont enregistrées dans le journal d&apos;audit.
      </p>
    </div>
  );
}
