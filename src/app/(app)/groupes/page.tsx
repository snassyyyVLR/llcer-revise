"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { collection, getCountFromServer, query, where } from "firebase/firestore";
import { useAuth } from "@/contexts/auth";
import { db } from "@/lib/firebase";
import { subscribeCategories, subscribeGroups } from "@/lib/store";
import { Avatar, Button, Card, EmptyState, Icon, PageHeader, Spinner } from "@/components/ui";
import { GroupCard } from "@/components/group-parts";
import { CreateCategoryDialog } from "@/components/create-dialogs";
import { useMemberCounts } from "@/lib/use-counts";
import type { Category, Group } from "@/lib/types";

function useUnreadCounts(groupIds: string[], readState: Record<string, number> | undefined): Record<string, number> {
  const [counts, setCounts] = useState<Record<string, number>>({});
  const readRef = useRef<Record<string, number>>(readState ?? {});
  readRef.current = readState ?? {};
  const key = groupIds.join("|");
  const readSig = groupIds.map((g) => readState?.[g] ?? 0).join("|");

  useEffect(() => {
    if (!key) return;
    let alive = true;
    const ids = key.split("|");
    const compute = async () => {
      const out: Record<string, number> = {};
      await Promise.all(
        ids.map(async (gid) => {
          const since = readRef.current[gid] ?? 0;
          try {
            const snap = await getCountFromServer(
              query(collection(db, "groupMessages"), where("groupId", "==", gid), where("createdAt", ">", since))
            );
            out[gid] = snap.data().count;
          } catch {
            out[gid] = 0;
          }
        })
      );
      if (alive) setCounts(out);
    };
    compute();
    const iv = setInterval(compute, 30_000);
    return () => {
      alive = false;
      clearInterval(iv);
    };
  }, [key, readSig]);

  return counts;
}

export default function MesGroupesPage() {
  const { profile, memberships, settings } = useAuth();
  const [categories, setCategories] = useState<Category[] | null>(null);
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  useEffect(() => subscribeCategories(setCategories), []);
  useEffect(() => subscribeGroups(null, setGroups), []);

  const myGroupIds = useMemo(() => memberships.map((m) => m.groupId), [memberships]);
  const unread = useUnreadCounts(myGroupIds, profile?.readState);
  const memberCounts = useMemberCounts(myGroupIds);

  const sections = useMemo(() => {
    if (!categories || !groups) return [];
    const catById = new Map(categories.map((c) => [c.id, c]));
    const byCat = new Map<string, Group[]>();
    for (const m of memberships) {
      const g = groups.find((x) => x.id === m.groupId);
      if (!g || g.isArchived) continue;
      const list = byCat.get(m.categoryId) ?? [];
      list.push(g);
      byCat.set(m.categoryId, list);
    }
    return categories
      .filter((c) => !c.isArchived && byCat.has(c.id))
      .sort((a, b) => a.position - b.position)
      .map((c) => ({
        category: c,
        groups: (byCat.get(c.id) ?? []).sort((a, b) => a.name.localeCompare(b.name, "fr")),
      }));
  }, [categories, groups, memberships]);

  const loading = !categories || !groups;

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="Mes groupes"
        subtitle={`Adhésions par catégorie · ${settings.siteName}`}
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <Icon name="plus" size={16} /> Créer une catégorie
          </Button>
        }
      />

      {loading ? (
        <div className="flex justify-center py-16">
          <Spinner size={26} className="text-accent" />
        </div>
      ) : sections.length === 0 ? (
        <EmptyState
          icon="categories"
          title="Vous n'avez encore rejoint aucun groupe"
          hint="Parcourez le répertoire des catégories pour rejoindre un groupe, ou créez la première catégorie de la classe."
          action={
            <div className="flex gap-2">
              <Link href="/categories">
                <Button variant="primary">
                  <Icon name="search" size={16} /> Parcourir les catégories
                </Button>
              </Link>
              <Button variant="secondary" onClick={() => setCreateOpen(true)}>
                <Icon name="plus" size={16} /> Créer une catégorie
              </Button>
            </div>
          }
        />
      ) : (
        <div className="space-y-7">
          {sections.map(({ category, groups: catGroups }) => (
            <section key={category.id}>
              <div className="mb-3 flex items-center gap-2.5">
                <Avatar id={category.id} name={category.name} size={30} />
                <Link href={`/categories/${category.slug}`} className="font-semibold text-ink hover:text-accent">
                  {category.name}
                </Link>
                <span className="text-[12px] text-muted">
                  {catGroups.length} groupe{catGroups.length > 1 ? "s" : ""}
                </span>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {catGroups.map((g) => (
                  <GroupCard key={g.id} group={g} categorySlug={category.slug} unread={unread[g.id]} memberCount={memberCounts[g.id]} />
                ))}
              </div>
            </section>
          ))}
          <Card className="flex items-center justify-between gap-3 p-4">
            <p className="text-sm text-muted">Une catégorie manque ? Créez-la, ou discutez sur le chat global.</p>
            <div className="flex gap-2">
              <Link href="/chat-global">
                <Button variant="secondary" size="sm">
                  <Icon name="chat" size={15} /> Chat global
                </Button>
              </Link>
              <Button size="sm" onClick={() => setCreateOpen(true)}>
                <Icon name="plus" size={15} /> Catégorie
              </Button>
            </div>
          </Card>
        </div>
      )}

      {createOpen && categories && (
        <CreateCategoryDialog open={createOpen} onClose={() => setCreateOpen(false)} existing={categories} />
      )}
    </div>
  );
}
