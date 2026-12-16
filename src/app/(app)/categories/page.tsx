"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/contexts/auth";
import { subscribeCategories, subscribeGroups } from "@/lib/store";
import { useMemberCounts } from "@/lib/use-counts";
import { Avatar, Badge, Button, Card, EmptyState, Icon, Input, PageHeader, Spinner } from "@/components/ui";
import { CreateCategoryDialog } from "@/components/create-dialogs";
import { normalizeName, timeAgo } from "@/lib/utils";
import type { Category, Group } from "@/lib/types";

export default function CategoriesPage() {
  const { profile, settings } = useAuth();
  const [categories, setCategories] = useState<Category[] | null>(null);
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [search, setSearch] = useState("");
  const [createOpen, setCreateOpen] = useState(false);

  useEffect(() => subscribeCategories(setCategories), []);
  useEffect(() => subscribeGroups(null, setGroups), []);

  // Live, rule-safe counts: the denormalized groupCount/memberCount fields are not
  // maintained by self-service joins/leaves and drift after merges/moves, so compute
  // everything from the subscriptions + count queries instead (same as the detail page).
  const visibleGroups = useMemo(() => (groups ?? []).filter((g) => !g.isArchived), [groups]);
  const memberCounts = useMemberCounts(visibleGroups.map((g) => g.id));

  const stats = useMemo(() => {
    const map = new Map<string, { groups: number; members: number; lastActivity: number }>();
    for (const g of visibleGroups) {
      const s = map.get(g.categoryId) ?? { groups: 0, members: 0, lastActivity: 0 };
      s.groups += 1;
      s.members += memberCounts[g.id] ?? 0;
      s.lastActivity = Math.max(s.lastActivity, g.lastActivityAt ?? 0);
      map.set(g.categoryId, s);
    }
    return map;
  }, [visibleGroups, memberCounts]);

  const filtered = useMemo(() => {
    if (!categories) return [];
    const q = normalizeName(search);
    return categories
      .filter((c) => !q || normalizeName(`${c.name} ${c.description}`).includes(q))
      .sort((a, b) => a.position - b.position);
  }, [categories, search]);

  const canCreate = !!profile && settings.selfServiceCategories;
  const loading = !categories || !groups;

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="Catégories"
        subtitle="Répertoire de la classe — rejoignez les groupes qui vous intéressent"
        actions={
          <Button onClick={() => setCreateOpen(true)} disabled={!canCreate} title={!canCreate ? "Création désactivée par l'administrateur" : undefined}>
            <Icon name="plus" size={16} /> Créer une catégorie
          </Button>
        }
      />

      <div className="relative mb-5">
        <Icon name="search" size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Rechercher une catégorie…" className="pl-9" aria-label="Rechercher une catégorie" />
      </div>

      {loading ? (
        <div className="flex justify-center py-16">
          <Spinner size={26} className="text-accent" />
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon="categories"
          title={search ? "Aucun résultat" : "Aucune catégorie pour l'instant"}
          hint={search ? "Essayez un autre mot-clé." : "Créez la première catégorie de la classe (Grammaire, Version, Thème…)."}
          action={
            canCreate ? (
              <Button onClick={() => setCreateOpen(true)}>
                <Icon name="plus" size={16} /> Créer une catégorie
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((c) => {
            const s = stats.get(c.id) ?? { groups: 0, members: 0, lastActivity: 0 };
            return (
              <Link key={c.id} href={`/categories/${c.slug}`} className="block">
                <Card className="flex h-full flex-col p-4">
                  <div className="mb-2 flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Avatar id={c.id} name={c.name} size={34} />
                      <div className="min-w-0">
                        <h3 className="truncate font-semibold text-ink">{c.name}</h3>
                        <p className="text-[11px] text-muted">
                          {s.groups} groupe{s.groups !== 1 ? "s" : ""} · {s.members} membre{s.members !== 1 ? "s" : ""}
                        </p>
                      </div>
                    </div>
                    {c.isLocked && (
                      <Badge tone="amber">
                        <Icon name="lock" size={11} />
                      </Badge>
                    )}
                    {c.isArchived && <Badge tone="neutral">Archivée</Badge>}
                  </div>
                  {c.description && <p className="mb-3 line-clamp-2 text-[13px] text-muted">{c.description}</p>}
                  <div className="mt-auto flex items-center justify-between pt-1 text-[12px] text-muted">
                    <span className="inline-flex items-center gap-1">
                      <Icon name="clock" size={13} /> {s.lastActivity ? timeAgo(s.lastActivity) : "aucune activité"}
                    </span>
                    <span className="inline-flex items-center gap-1 font-medium text-accent">
                      Groupes <Icon name="right" size={14} />
                    </span>
                  </div>
                </Card>
              </Link>
            );
          })}
        </div>
      )}

      {createOpen && categories && <CreateCategoryDialog open={createOpen} onClose={() => setCreateOpen(false)} existing={categories} />}
    </div>
  );
}
