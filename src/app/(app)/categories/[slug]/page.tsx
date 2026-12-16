"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useAuth } from "@/contexts/auth";
import {
  deleteCategory,
  mergeCategory,
  reorderCategories,
  subscribeCategories,
  subscribeGroups,
  subscribeUsers,
  transferCategoryOwnership,
  updateCategory,
} from "@/lib/store";
import { Avatar, Badge, Button, Card, ConfirmDialog, EmptyState, Icon, Input, Modal, PageHeader, Select, Spinner, Textarea, useToast } from "@/components/ui";
import { CreateGroupDialog } from "@/components/create-dialogs";
import { GroupCard } from "@/components/group-parts";
import { useMemberCounts } from "@/lib/use-counts";
import { formatDate } from "@/lib/utils";
import type { AppUser, Category, Group } from "@/lib/types";

type MenuAction =
  | "rename"
  | "transfer"
  | "merge"
  | "delete"
  | null;

export default function CategoryDetailPage() {
  const params = useParams<{ slug: string }>();
  const { profile, settings } = useAuth();
  const toast = useToast();
  const [categories, setCategories] = useState<Category[] | null>(null);
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [users, setUsers] = useState<AppUser[]>([]);
  const [search, setSearch] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [action, setAction] = useState<MenuAction>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [targetId, setTargetId] = useState("");
  const [groupDecisions, setGroupDecisions] = useState<Record<string, "move" | "archive">>({});
  const [moveTarget, setMoveTarget] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => subscribeCategories(setCategories), []);
  useEffect(() => subscribeGroups(null, setGroups), []);
  useEffect(() => subscribeUsers(setUsers), []);

  const category = useMemo(() => categories?.find((c) => c.slug === params.slug) ?? null, [categories, params.slug]);
  const catGroups = useMemo(
    () => (groups ?? []).filter((g) => g.categoryId === category?.id).sort((a, b) => a.name.localeCompare(b.name, "fr")),
    [groups, category]
  );
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? catGroups.filter((g) => `${g.name} ${g.description}`.toLowerCase().includes(q)) : catGroups;
  }, [catGroups, search]);
  const memberCounts = useMemberCounts(catGroups.map((g) => g.id));

  const isAdmin = profile?.role === "admin";
  const isOwner = category?.ownerId === profile?.uid;
  const canManage = isAdmin || isOwner;
  const canArchive = !!category && (isAdmin ? true : isOwner && catGroups.length === 0);
  const otherCategories = useMemo(() => (categories ?? []).filter((c) => c.id !== category?.id), [categories, category]);

  useEffect(() => {
    if (category) {
      setName(category.name);
      setDescription(category.description);
    }
  }, [category?.id]);

  if (!categories || !groups) {
    return (
      <div className="flex justify-center py-16">
        <Spinner size={26} className="text-accent" />
      </div>
    );
  }

  if (!category) {
    return (
      <div className="mx-auto max-w-3xl">
        <EmptyState
          icon="info"
          title="Catégorie introuvable"
          action={
            <Link href="/categories">
              <Button variant="secondary">Retour aux catégories</Button>
            </Link>
          }
        />
      </div>
    );
  }

  const members = catGroups.reduce((acc, g) => acc + (memberCounts[g.id] ?? g.memberCount ?? 0), 0);

  const saveRename = async () => {
    if (!profile || !category) return;
    setBusy(true);
    try {
      await updateCategory(profile, category.id, { name: name.trim(), description: description.trim() }, "category.rename");
      toast("Catégorie mise à jour", "ok");
      setAction(null);
    } catch {
      toast("Modification impossible", "error");
    }
    setBusy(false);
  };

  const doTransfer = async () => {
    if (!profile || !category || !targetId) return;
    const target = users.find((u) => u.uid === targetId);
    if (!target) return;
    setBusy(true);
    try {
      await transferCategoryOwnership(profile, category, target);
      toast(`Propriété transférée à ${target.name}`, "ok");
      setAction(null);
      setTargetId("");
    } catch {
      toast("Transfert impossible", "error");
    }
    setBusy(false);
  };

  const doMerge = async () => {
    if (!profile || !category || !targetId) return;
    const target = otherCategories.find((c) => c.id === targetId);
    if (!target) return;
    setBusy(true);
    try {
      await mergeCategory(profile, category, target);
      toast(`Catégorie fusionnée dans « ${target.name} »`, "ok");
      setAction(null);
    } catch {
      toast("Fusion impossible", "error");
    }
    setBusy(false);
  };

  const doDelete = async () => {
    if (!profile || !category) return;
    const target = otherCategories.find((c) => c.id === moveTarget) ?? otherCategories[0];
    setBusy(true);
    try {
      await deleteCategory(
        profile,
        category,
        catGroups.map((g) => ({ group: g, mode: groupDecisions[g.id] ?? "move", target }))
      );
      toast("Catégorie supprimée", "ok");
      setAction(null);
      window.location.href = "/categories";
    } catch {
      toast("Suppression impossible", "error");
    }
    setBusy(false);
  };

  const toggleLock = async () => {
    if (!profile || !category || !isAdmin) return;
    try {
      await updateCategory(profile, category.id, { isLocked: !category.isLocked }, category.isLocked ? "category.unlock" : "category.lock");
      toast(category.isLocked ? "Catégorie déverrouillée" : "Catégorie verrouillée", "ok");
    } catch {
      toast("Action impossible", "error");
    }
  };

  const toggleArchive = async () => {
    if (!profile || !category) return;
    try {
      await updateCategory(profile, category.id, { isArchived: !category.isArchived }, category.isArchived ? "category.restore" : "category.archive");
      toast(category.isArchived ? "Catégorie restaurée" : "Catégorie archivée", "ok");
    } catch {
      toast("Action impossible", "error");
    }
  };

  const move = async (dir: "up" | "down") => {
    if (!profile) return;
    await reorderCategories(profile, categories, category.id, dir);
  };

  const position = categories.filter((c) => !c.isArchived).indexOf(category) + 1;

  return (
    <div className="mx-auto max-w-5xl">
      <nav className="mb-3 flex items-center gap-1 text-[13px] text-muted" aria-label="Fil d'Ariane">
        <Link href="/categories" className="hover:text-accent">
          Catégories
        </Link>
        <Icon name="right" size={13} />
        <span className="font-medium text-ink">{category.name}</span>
      </nav>

      <PageHeader
        title={category.name}
        subtitle={category.description || "Aucune description"}
        actions={
          <div className="flex items-center gap-2">
            {settings.selfServiceGroups && profile?.status === "active" && (
              <Button onClick={() => setCreateOpen(true)} disabled={category.isLocked}>
                <Icon name="plus" size={16} /> Créer un groupe
              </Button>
            )}
            {canManage && (
              <div className="relative">
                <Button variant="secondary" onClick={() => setMenuOpen((v) => !v)} aria-expanded={menuOpen} aria-haspopup="menu">
                  <Icon name="settings" size={16} /> Gérer
                </Button>
                {menuOpen && (
                  <div className="absolute right-0 z-20 mt-1 w-56 overflow-hidden rounded-xl border border-line bg-surface py-1 shadow-pop" role="menu">
                    {(isOwner || isAdmin) && (
                      <MenuItem
                        icon="edit"
                        label="Renommer / décrire"
                        onClick={() => {
                          setAction("rename");
                          setMenuOpen(false);
                        }}
                      />
                    )}
                    {(isOwner || isAdmin) && (
                      <MenuItem
                        icon="swap"
                        label="Transférer la propriété"
                        onClick={() => {
                          setAction("transfer");
                          setMenuOpen(false);
                        }}
                      />
                    )}
                    {canArchive && (
                      <MenuItem
                        icon="archive"
                        label={category.isArchived ? "Restaurer" : "Archiver"}
                        onClick={() => {
                          toggleArchive();
                          setMenuOpen(false);
                        }}
                      />
                    )}
                    {isAdmin && (
                      <MenuItem
                        icon="lock"
                        label={category.isLocked ? "Déverrouiller" : "Verrouiller"}
                        onClick={() => {
                          toggleLock();
                          setMenuOpen(false);
                        }}
                      />
                    )}
                    {isAdmin && catGroups.length > 0 && (
                      <MenuItem
                        icon="swap"
                        label="Fusionner dans…"
                        onClick={() => {
                          setAction("merge");
                          setMenuOpen(false);
                        }}
                      />
                    )}
                    {isAdmin && (
                      <MenuItem
                        icon="trash"
                        label="Supprimer"
                        danger
                        onClick={() => {
                          setAction("delete");
                          setMenuOpen(false);
                        }}
                      />
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        }
      />

      <div className="mb-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px] text-muted">
        <span className="inline-flex items-center gap-1.5">
          <Icon name="categories" size={14} /> {catGroups.length} groupe{catGroups.length > 1 ? "s" : ""}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Icon name="users" size={14} /> {members} membre{members !== 1 ? "s" : ""}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Icon name="user" size={14} /> Propriétaire : {category.ownerName}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Icon name="clock" size={14} /> créée le {formatDate(category.createdAt)}
        </span>
        {canManage && !category.isArchived && (
          <span className="inline-flex items-center gap-1">
            <button className="rounded p-1 hover:bg-slate-100" aria-label="Monter" onClick={() => move("up")}>
              <Icon name="up" size={14} />
            </button>
            <span>#{position}</span>
            <button className="rounded p-1 hover:bg-slate-100" aria-label="Descendre" onClick={() => move("down")}>
              <Icon name="down" size={14} />
            </button>
          </span>
        )}
        {category.isLocked && (
          <Badge tone="amber">
            <Icon name="lock" size={11} /> Verrouillée — création de groupes gelée
          </Badge>
        )}
        {category.isArchived && <Badge tone="neutral">Archivée</Badge>}
      </div>

      <div className="relative mb-5">
        <Icon name="search" size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Rechercher un groupe…" className="pl-9" aria-label="Rechercher un groupe" />
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon="users"
          title={search ? "Aucun résultat" : "Aucun groupe dans cette catégorie"}
          hint={
            search
              ? "Essayez un autre mot-clé."
              : settings.selfServiceGroups
                ? "Créez le premier groupe — il sera ouvert à tous les membres."
                : "La création de groupes est gérée par l'administrateur."
          }
          action={
            settings.selfServiceGroups && profile?.status === "active" && !category.isLocked ? (
              <Button onClick={() => setCreateOpen(true)}>
                <Icon name="plus" size={16} /> Créer un groupe
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((g) => (
            <GroupCard key={g.id} group={g} categorySlug={category.slug} memberCount={memberCounts[g.id]} />
          ))}
        </div>
      )}

      {createOpen && (
        <CreateGroupDialog open={createOpen} onClose={() => setCreateOpen(false)} category={category} existing={catGroups} />
      )}

      {/* Rename / describe */}
      <Modal
        open={action === "rename"}
        onClose={() => setAction(null)}
        title="Modifier la catégorie"
        footer={
          <>
            <Button variant="secondary" onClick={() => setAction(null)}>
              Annuler
            </Button>
            <Button onClick={saveRename} loading={busy} disabled={!name.trim()}>
              Enregistrer
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} aria-label="Nom" />
          <Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} maxLength={300} placeholder="Description" aria-label="Description" />
        </div>
      </Modal>

      {/* Transfer ownership */}
      <Modal
        open={action === "transfer"}
        onClose={() => setAction(null)}
        title="Transférer la propriété"
        footer={
          <>
            <Button variant="secondary" onClick={() => setAction(null)}>
              Annuler
            </Button>
            <Button onClick={doTransfer} loading={busy} disabled={!targetId}>
              Transférer
            </Button>
          </>
        }
      >
        <p className="mb-3 text-sm text-slate-700">Choisissez le nouveau propriétaire de « {category.name} ».</p>
        <Select value={targetId} onChange={(e) => setTargetId(e.target.value)} aria-label="Nouveau propriétaire">
          <option value="">Sélectionner un utilisateur…</option>
          {users
            .filter((u) => u.uid !== category.ownerId && u.status !== "banned")
            .map((u) => (
              <option key={u.uid} value={u.uid}>
                {u.name} ({u.email})
              </option>
            ))}
        </Select>
      </Modal>

      {/* Merge */}
      <Modal
        open={action === "merge"}
        onClose={() => setAction(null)}
        title="Fusionner la catégorie"
        footer={
          <>
            <Button variant="secondary" onClick={() => setAction(null)}>
              Annuler
            </Button>
            <Button onClick={doMerge} loading={busy} disabled={!targetId}>
              Fusionner
            </Button>
          </>
        }
      >
        <p className="mb-3 text-sm text-slate-700">
          Les {catGroups.length} groupe{catGroups.length > 1 ? "s" : ""} de « {category.name} » seront déplacés vers la
          catégorie cible, qui disparaîtra ensuite. Les publications sont conservées.
        </p>
        <Select value={targetId} onChange={(e) => setTargetId(e.target.value)} aria-label="Catégorie cible">
          <option value="">Catégorie cible…</option>
          {otherCategories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
      </Modal>

      {/* Delete with reassignment */}
      <Modal
        open={action === "delete"}
        onClose={() => setAction(null)}
        title="Supprimer la catégorie"
        footer={
          <>
            <Button variant="secondary" onClick={() => setAction(null)}>
              Annuler
            </Button>
            <Button variant="danger" onClick={doDelete} loading={busy}>
              Supprimer
            </Button>
          </>
        }
      >
        <p className="mb-3 text-sm text-slate-700">
          Avant suppression, choisissez le sort de chaque groupe — aucun travail étudiant n&apos;est détruit :
        </p>
        {catGroups.length > 0 && (
          <div className="mb-3">
            <Select value={moveTarget} onChange={(e) => setMoveTarget(e.target.value)} aria-label="Catégorie de destination">
              <option value="">Déplacer les groupes vers…</option>
              {otherCategories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </div>
        )}
        <div className="space-y-2">
          {catGroups.map((g) => (
            <div key={g.id} className="flex items-center gap-2 rounded-xl border border-line p-2.5">
              <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink">{g.name}</span>
              <Select
                className="w-56"
                value={groupDecisions[g.id] ?? "move"}
                onChange={(e) => setGroupDecisions((d) => ({ ...d, [g.id]: e.target.value as "move" | "archive" }))}
                aria-label={`Sort du groupe ${g.name}`}
              >
                <option value="move">Déplacer vers {otherCategories.find((c) => c.id === moveTarget)?.name ?? "…"}</option>
                <option value="archive">Archiver</option>
              </Select>
            </div>
          ))}
          {catGroups.length === 0 && <p className="text-sm text-muted">Catégorie vide.</p>}
        </div>
      </Modal>
    </div>
  );
}

function MenuItem({ icon, label, onClick, danger }: { icon: string; label: string; onClick: () => void; danger?: boolean }) {
  return (
    <button
      role="menuitem"
      onClick={onClick}
      className={`flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-sm hover:bg-slate-50 ${danger ? "text-danger" : "text-slate-700"}`}
    >
      <Icon name={icon} size={16} />
      {label}
    </button>
  );
}
