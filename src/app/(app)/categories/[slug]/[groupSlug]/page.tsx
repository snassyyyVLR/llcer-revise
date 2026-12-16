"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useAuth } from "@/contexts/auth";
import {
  deleteGroup,
  mergeGroup,
  softDeleteLesson,
  subscribeCategories,
  subscribeGroups,
  subscribeLessons,
  setLessonPinned,
  subscribeSubcategories,
  createSubcategory,
  deleteSubcategory,
  transferGroupOwnership,
  updateGroup,
  subscribeUsers,
} from "@/lib/store";
import { Avatar, Badge, Button, Card, ConfirmDialog, EmptyState, Icon, Input, Modal, PageHeader, Select, Spinner, Textarea, useToast } from "@/components/ui";
import { ChatRoom } from "@/components/chat";
import { LessonEditor } from "@/components/lesson-editor";
import { JoinLeaveButtons, LeaveGroupDialog } from "@/components/group-parts";
import { useMemberCounts } from "@/lib/use-counts";
import { excerpt, formatDate, timeAgo } from "@/lib/utils";
import type { AppUser, Category, Group, Lesson, Subcategory } from "@/lib/types";

type MenuAction = "rename" | "transfer" | "merge" | "delete" | null;

export default function GroupPage() {
  const params = useParams<{ slug: string; groupSlug: string }>();
  const router = useRouter();
  const { profile, settings, isMemberOf } = useAuth();
  const toast = useToast();

  const [categories, setCategories] = useState<Category[] | null>(null);
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [lessons, setLessons] = useState<Lesson[] | null>(null);
  const [subcats, setSubcats] = useState<Subcategory[]>([]);
  const [users, setUsers] = useState<AppUser[]>([]);
  const [tab, setTab] = useState<"lecons" | "discussion">("lecons");
  const [subFilter, setSubFilter] = useState<string>("");
  const [search, setSearch] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [action, setAction] = useState<MenuAction>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editLesson, setEditLesson] = useState<Lesson | null>(null);
  const [deleteLesson, setDeleteLesson] = useState<Lesson | null>(null);
  const [deleteReason, setDeleteReason] = useState("");
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [targetId, setTargetId] = useState("");
  const [subName, setSubName] = useState("");
  const [subManageOpen, setSubManageOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => subscribeCategories(setCategories), []);
  useEffect(() => subscribeGroups(null, setGroups), []);
  useEffect(() => subscribeUsers(setUsers), []);

  const category = useMemo(() => categories?.find((c) => c.slug === params.slug) ?? null, [categories, params.slug]);
  const group = useMemo(
    () => (groups ?? []).find((g) => g.slug === params.groupSlug && g.categoryId === category?.id) ?? null,
    [groups, category, params.groupSlug]
  );

  useEffect(() => {
    if (!group) return;
    return subscribeLessons(group.id, setLessons);
  }, [group?.id]);
  useEffect(() => {
    if (!group) return;
    return subscribeSubcategories(group.id, setSubcats);
  }, [group?.id]);

  useEffect(() => {
    if (group) {
      setName(group.name);
      setDescription(group.description);
    }
  }, [group?.id]);

  const isAdmin = profile?.role === "admin";
  const isOwner = group?.ownerId === profile?.uid;
  const membership = group ? isMemberOf(group.id) : undefined;
  const canPost = !!group && (membership || isOwner || isAdmin);
  const canModerate = !!group && (isOwner || isAdmin);
  const canArchive = !!group && (isAdmin || (isOwner && (lessons ?? []).length === 0));
  const allGroups = useMemo(() => (groups ?? []).filter((g) => g.id !== group?.id && !g.isArchived), [groups, group]);
  const activeSubs = subcats;
  const memberCounts = useMemberCounts(group ? [group.id] : []);

  const visibleLessons = useMemo(() => {
    let list = (lessons ?? []).filter((l) => l.deletedAt == null);
    if (subFilter) list = list.filter((l) => l.subcategoryId === subFilter);
    const q = search.trim().toLowerCase();
    if (q) list = list.filter((l) => `${l.title} ${l.bodyMd}`.toLowerCase().includes(q));
    return [...list].sort((a, b) => (b.isPinned ? 1 : 0) - (a.isPinned ? 1 : 0) || b.createdAt - a.createdAt);
  }, [lessons, subFilter, search]);

  if (!categories || !groups || (group && lessons == null)) {
    return (
      <div className="flex justify-center py-16">
        <Spinner size={26} className="text-accent" />
      </div>
    );
  }

  if (!category || !group) {
    return (
      <div className="mx-auto max-w-3xl">
        <EmptyState
          icon="info"
          title="Groupe introuvable"
          action={
            <Link href="/categories">
              <Button variant="secondary">Retour aux catégories</Button>
            </Link>
          }
        />
      </div>
    );
  }

  // ---------- actions ----------

  const saveRename = async () => {
    if (!profile || !group) return;
    setBusy(true);
    try {
      await updateGroup(profile, group.id, { name: name.trim(), description: description.trim() }, "group.rename");
      toast("Groupe mis à jour", "ok");
      setAction(null);
    } catch {
      toast("Modification impossible", "error");
    }
    setBusy(false);
  };

  const doTransfer = async () => {
    if (!profile || !group || !targetId) return;
    const target = users.find((u) => u.uid === targetId);
    if (!target) return;
    setBusy(true);
    try {
      await transferGroupOwnership(profile, group, target);
      toast(`Propriété transférée à ${target.name}`, "ok");
      setAction(null);
      setTargetId("");
    } catch {
      toast("Transfert impossible", "error");
    }
    setBusy(false);
  };

  const doMerge = async () => {
    if (!profile || !group || !targetId) return;
    const target = allGroups.find((g) => g.id === targetId);
    if (!target) return;
    setBusy(true);
    try {
      await mergeGroup(profile, group, target);
      toast(`Groupe fusionné dans « ${target.name} »`, "ok");
      router.push(`/categories/${category.slug}/${target.slug}`);
    } catch {
      toast("Fusion impossible", "error");
    }
    setBusy(false);
  };

  const doDelete = async () => {
    if (!profile || !group) return;
    setBusy(true);
    try {
      await deleteGroup(profile, group);
      toast("Groupe supprimé (contenu archivé)", "ok");
      router.push(`/categories/${category.slug}`);
    } catch {
      toast("Suppression impossible", "error");
    }
    setBusy(false);
  };

  const toggleLock = async () => {
    if (!profile || !group || !isAdmin) return;
    try {
      await updateGroup(profile, group.id, { isLocked: !group.isLocked }, group.isLocked ? "group.unlock" : "group.lock");
      toast(group.isLocked ? "Groupe déverrouillé" : "Groupe verrouillé", "ok");
    } catch {
      toast("Action impossible", "error");
    }
  };

  const toggleArchive = async () => {
    if (!profile || !group) return;
    try {
      await updateGroup(profile, group.id, { isArchived: !group.isArchived }, group.isArchived ? "group.restore" : "group.archive");
      toast(group.isArchived ? "Groupe restauré" : "Groupe archivé", "ok");
    } catch {
      toast("Action impossible", "error");
    }
  };

  const addSub = async () => {
    if (!profile || !group || !subName.trim()) return;
    try {
      await createSubcategory(profile, group, subName.trim(), subcats);
      toast("Sous-catégorie créée", "ok");
      setSubName("");
    } catch {
      toast("Création impossible", "error");
    }
  };

  const removeSub = async (sub: Subcategory) => {
    if (!profile) return;
    try {
      await deleteSubcategory(profile, sub);
      if (subFilter === sub.id) setSubFilter("");
      toast("Sous-catégorie supprimée", "ok");
    } catch {
      toast("Suppression impossible", "error");
    }
  };

  const doDeleteLesson = async () => {
    if (!profile || !deleteLesson) return;
    try {
      await softDeleteLesson(profile, deleteLesson, deleteReason.trim() || (deleteLesson.authorId === profile.uid ? "Supprimée par son auteur" : "Modération"));
      toast("Leçon masquée", "ok");
    } catch {
      toast("Suppression impossible", "error");
    }
    setDeleteLesson(null);
    setDeleteReason("");
  };

  const chatDisabled =
    !canPost || profile?.status === "suspended" || group.isLocked || group.isArchived;
  const chatDisabledReason = group.isArchived
    ? "Groupe archivé : lecture seule."
    : group.isLocked
      ? "Groupe verrouillé : discussion en lecture seule."
      : profile?.status === "suspended"
        ? "Compte suspendu : lecture seule."
        : !canPost
          ? "Rejoignez le groupe pour participer à la discussion."
          : undefined;

  const subName_ = (id: string | null) => subcats.find((s) => s.id === id)?.name;

  return (
    <div className="mx-auto max-w-5xl">
      <nav className="mb-3 flex flex-wrap items-center gap-1 text-[13px] text-muted" aria-label="Fil d'Ariane">
        <Link href="/categories" className="hover:text-accent">
          Catégories
        </Link>
        <Icon name="right" size={13} />
        <Link href={`/categories/${category.slug}`} className="hover:text-accent">
          {category.name}
        </Link>
        <Icon name="right" size={13} />
        <span className="font-medium text-ink">{group.name}</span>
      </nav>

      <PageHeader
        title={group.name}
        subtitle={group.description || "Aucune description"}
        actions={
          <div className="flex items-center gap-2">
            <JoinLeaveButtons group={group} />
            {canPost && profile?.status === "active" && (
              <Button
                onClick={() => {
                  setEditLesson(null);
                  setEditorOpen(true);
                }}
                disabled={group.isLocked || group.isArchived}
              >
                <Icon name="plus" size={16} /> Leçon
              </Button>
            )}
            {canModerate && (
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
                        icon="categories"
                        label="Sous-catégories"
                        onClick={() => {
                          setSubManageOpen(true);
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
                        label={group.isArchived ? "Restaurer" : "Archiver"}
                        onClick={() => {
                          toggleArchive();
                          setMenuOpen(false);
                        }}
                      />
                    )}
                    {isAdmin && (
                      <MenuItem
                        icon="lock"
                        label={group.isLocked ? "Déverrouiller" : "Verrouiller"}
                        onClick={() => {
                          toggleLock();
                          setMenuOpen(false);
                        }}
                      />
                    )}
                    {isAdmin && (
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
                    {(isOwner || isAdmin) && (
                      <MenuItem
                        icon="logout"
                        label="Quitter le groupe"
                        onClick={() => {
                          setLeaveOpen(true);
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

      <div className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px] text-muted">
        <span className="inline-flex items-center gap-1.5">
          <Icon name="users" size={14} /> {group ? memberCounts[group.id] ?? group.memberCount : 0} membre{group && (memberCounts[group.id] ?? group.memberCount) !== 1 ? "s" : ""}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Icon name="user" size={14} /> Propriétaire : {group.ownerName}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Icon name="doc" size={14} /> {visibleLessons.length} leçon{visibleLessons.length > 1 ? "s" : ""}
        </span>
        {group.isLocked && (
          <Badge tone="amber">
            <Icon name="lock" size={11} /> Verrouillé
          </Badge>
        )}
        {group.isArchived && <Badge tone="neutral">Archivé</Badge>}
      </div>

      {!membership && !isOwner && !isAdmin && (
        <Card className="mb-4 flex items-center gap-3 border-dashed p-3.5 text-sm text-muted">
          <Icon name="info" size={18} className="text-accent" />
          Vous consultez ce groupe en lecture seule. Rejoignez-le pour publier des leçons et discuter.
        </Card>
      )}

      {/* Subcategories */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <button
          onClick={() => setSubFilter("")}
          className={`rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-colors ${!subFilter ? "bg-accent text-white" : "bg-white text-slate-600 hover:bg-slate-100 border border-line"}`}
        >
          Tout le groupe
        </button>
        {activeSubs.map((s) => (
          <button
            key={s.id}
            onClick={() => setSubFilter(subFilter === s.id ? "" : s.id)}
            className={`rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-colors ${subFilter === s.id ? "bg-accent text-white" : "bg-white text-slate-600 hover:bg-slate-100 border border-line"}`}
          >
            {s.name}
          </button>
        ))}
        {canModerate && (
          <button
            onClick={() => setSubManageOpen(true)}
            className="rounded-full border border-dashed border-line px-3 py-1.5 text-[13px] text-muted hover:bg-slate-100"
            aria-label="Gérer les sous-catégories"
          >
            <Icon name="plus" size={13} className="inline" /> Sous-catégorie
          </button>
        )}
      </div>

      {/* Tabs */}
      <div className="mb-4">
        <div className="flex gap-1 rounded-xl bg-slate-100 p-1" role="tablist">
          {[
            { id: "lecons", label: "Leçons", icon: "book", count: visibleLessons.length },
            { id: "discussion", label: "Discussion", icon: "chat" },
          ].map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id as "lecons" | "discussion")}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${tab === t.id ? "bg-white text-ink shadow-sm" : "text-muted hover:text-ink"}`}
            >
              <Icon name={t.icon} size={16} />
              {t.label}
              {typeof t.count === "number" && <span className="text-xs text-muted">({t.count})</span>}
            </button>
          ))}
        </div>
      </div>

      {tab === "lecons" ? (
        <div>
          <div className="mb-4 flex gap-2">
            <div className="relative flex-1">
              <Icon name="search" size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Rechercher dans les leçons (titre et contenu)…" className="pl-9" aria-label="Rechercher dans les leçons" />
            </div>
          </div>
          {visibleLessons.length === 0 ? (
            <EmptyState
              icon="book"
              title={search ? "Aucun résultat" : "Aucune leçon pour l'instant"}
              hint={search ? "Essayez un autre mot-clé." : canPost ? "Partagez votre premier cours en markdown." : undefined}
              action={
                canPost && !search ? (
                  <Button
                    onClick={() => {
                      setEditLesson(null);
                      setEditorOpen(true);
                    }}
                  >
                    <Icon name="plus" size={16} /> Nouvelle leçon
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className="space-y-3">
              {visibleLessons.map((l) => (
                <Card key={l.id} className="group p-4">
                  <div className="mb-1.5 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link href={`/lecons/${l.id}`} className="truncate font-semibold text-ink hover:text-accent">
                          {l.title}
                        </Link>
                        {l.isPinned && (
                          <Badge tone="amber">
                            <Icon name="pin" size={11} /> Épinglée
                          </Badge>
                        )}
                        {l.subcategoryId && <Badge tone="neutral">{subName_(l.subcategoryId)}</Badge>}
                        {(l.attachmentsCount ?? 0) > 0 && (
                          <Badge tone="neutral">
                            <Icon name="file" size={11} /> {l.attachmentsCount}
                          </Badge>
                        )}
                      </div>
                      <p className="mt-1 line-clamp-2 text-[13px] text-muted">
                        {excerpt(l.bodyMd, 180) || ((l.attachmentsCount ?? 0) > 0 ? "Leçon avec fichiers joints, sans texte." : "")}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {l.authorId === profile?.uid && profile?.status === "active" && !group.isArchived && !group.isLocked && (
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label="Modifier"
                          onClick={() => {
                            setEditLesson(l);
                            setEditorOpen(true);
                          }}
                        >
                          <Icon name="edit" size={15} />
                        </Button>
                      )}
                      {canModerate && (
                        <>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={l.isPinned ? "Désépingler" : "Épingler"}
                            onClick={async () => {
                              try {
                                await setLessonPinned(profile!, l, !l.isPinned);
                              } catch {
                                toast("Action impossible", "error");
                              }
                            }}
                          >
                            <Icon name="pin" size={15} />
                          </Button>
                          <Button variant="ghost" size="icon" aria-label="Masquer" onClick={() => setDeleteLesson(l)}>
                            <Icon name="trash" size={15} />
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-muted">
                    <span className="inline-flex items-center gap-1.5">
                      <Avatar id={l.authorId} name={l.authorName} size={18} /> {l.authorId === profile?.uid ? "Vous" : l.authorName}
                    </span>
                    <span title={formatDate(l.createdAt)}>{timeAgo(l.createdAt)}</span>
                    {l.editedAt && <span className="italic">(modifiée)</span>}
                    {l.tags.map((t) => (
                      <Badge key={t} tone="blue">
                        {t}
                      </Badge>
                    ))}
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>
      ) : (
        <ChatRoom
          kind="group"
          groupId={group.id}
          subFilter={subFilter || null}
          readKey={group.id}
          disabled={chatDisabled}
          disabledReason={chatDisabledReason}
          canModerate={canModerate}
          placeholder="Discuter de cette leçon / de ce groupe…"
          className="h-[calc(100dvh-330px)] min-h-[380px]"
        />
      )}

      {/* Lesson editor */}
      {editorOpen && (
        <LessonEditor
          open={editorOpen}
          onClose={() => {
            setEditorOpen(false);
            setEditLesson(null);
          }}
          groupId={group.id}
          categoryId={category.id}
          subcategories={subcats}
          existing={editLesson}
          defaultSubId={subFilter || null}
        />
      )}

      {/* Delete lesson */}
      <Modal
        open={!!deleteLesson}
        onClose={() => {
          setDeleteLesson(null);
          setDeleteReason("");
        }}
        title="Masquer la leçon"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleteLesson(null)}>
              Annuler
            </Button>
            <Button variant="danger" onClick={doDeleteLesson}>
              Masquer
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-sm text-slate-700">
          <p>« {deleteLesson?.title} » sera masquée pour tous (restaurable depuis l&apos;administration).</p>
          {deleteLesson && deleteLesson.authorId !== profile?.uid && (
            <Textarea value={deleteReason} onChange={(e) => setDeleteReason(e.target.value)} rows={2} placeholder="Motif (optionnel)" maxLength={200} />
          )}
        </div>
      </Modal>

      {/* Subcategory management */}
      <Modal
        open={subManageOpen}
        onClose={() => setSubManageOpen(false)}
        title="Sous-catégories du groupe"
        footer={
          <Button variant="secondary" onClick={() => setSubManageOpen(false)}>
            Fermer
          </Button>
        }
      >
        <div className="space-y-4">
          <div className="flex gap-2">
            <Input value={subName} onChange={(e) => setSubName(e.target.value)} placeholder="Ex. : Chapitre 3, Thème du semestre…" maxLength={60} />
            <Button onClick={addSub} disabled={!subName.trim()}>
              Ajouter
            </Button>
          </div>
          {subcats.length === 0 ? (
            <p className="text-sm text-muted">Aucune sous-catégorie. Une seule hiérarchie : Catégorie → Groupe → Sous-catégorie.</p>
          ) : (
            <ul className="space-y-1.5">
              {subcats.map((s) => (
                <li key={s.id} className="flex items-center justify-between rounded-xl border border-line px-3 py-2 text-sm">
                  <span className="font-medium text-ink">{s.name}</span>
                  <Button variant="ghost" size="icon" aria-label={`Supprimer ${s.name}`} onClick={() => removeSub(s)}>
                    <Icon name="trash" size={15} />
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <p className="text-[12px] text-muted">Supprimer une sous-catégorie déplace ses leçons et messages à la racine du groupe.</p>
        </div>
      </Modal>

      {/* Rename / describe */}
      <Modal
        open={action === "rename"}
        onClose={() => setAction(null)}
        title="Modifier le groupe"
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
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} aria-label="Nom du groupe" />
          <Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} maxLength={300} placeholder="Description" aria-label="Description" />
        </div>
      </Modal>

      {/* Transfer */}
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
        <p className="mb-3 text-sm text-slate-700">Choisissez le nouveau propriétaire de « {group.name} ».</p>
        <Select value={targetId} onChange={(e) => setTargetId(e.target.value)} aria-label="Nouveau propriétaire">
          <option value="">Sélectionner un utilisateur…</option>
          {users
            .filter((u) => u.uid !== group.ownerId && u.status !== "banned")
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
        title="Fusionner le groupe"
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
          Les leçons, messages et membres de « {group.name} » seront déplacés vers le groupe cible, qui disparaîtra ensuite.
        </p>
        <Select value={targetId} onChange={(e) => setTargetId(e.target.value)} aria-label="Groupe cible">
          <option value="">Groupe cible…</option>
          {allGroups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.categoryName} · {g.name}
            </option>
          ))}
        </Select>
      </Modal>

      {/* Delete group */}
      <ConfirmDialog
        open={action === "delete"}
        onClose={() => setAction(null)}
        onConfirm={doDelete}
        loading={busy}
        danger
        title="Supprimer le groupe"
        message={
          <p>
            Les leçons et messages seront archivés (masqués, restaurables), les adhésions supprimées. Cette action est
            enregistrée dans le journal d&apos;audit.
          </p>
        }
        confirmLabel="Supprimer le groupe"
      />

      <LeaveGroupDialog open={leaveOpen} onClose={() => setLeaveOpen(false)} group={group} onLeft={() => router.push(`/categories/${category.slug}`)} />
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
