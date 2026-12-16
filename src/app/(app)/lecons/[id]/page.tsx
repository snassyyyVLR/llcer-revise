"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { doc, getDoc } from "firebase/firestore";
import { useAuth } from "@/contexts/auth";
import { db } from "@/lib/firebase";
import { restoreLesson, setLessonPinned, softDeleteLesson, hardDeleteLesson, subscribeCategories, subscribeGroups, subscribeSubcategories } from "@/lib/store";
import { Markdown } from "@/lib/markdown";
import { Avatar, Badge, Button, Card, EmptyState, Icon, Modal, Spinner, Textarea, useToast } from "@/components/ui";
import { LessonEditor } from "@/components/lesson-editor";
import { AttachmentList } from "@/components/attachments";
import { formatDateTime, timeAgo } from "@/lib/utils";
import type { Category, Group, Lesson, Subcategory } from "@/lib/types";

export default function LessonPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { profile } = useAuth();
  const toast = useToast();
  const [lesson, setLesson] = useState<Lesson | null | "missing">(null);
  const [categories, setCategories] = useState<Category[] | null>(null);
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [subcats, setSubcats] = useState<Subcategory[]>([]);
  const [editorOpen, setEditorOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [reason, setReason] = useState("");

  useEffect(() => {
    const ref = doc(db, "lessons", params.id);
    getDoc(ref)
      .then((snap) => {
        setLesson(snap.exists() ? ({ id: snap.id, ...snap.data() } as Lesson) : "missing");
      })
      .catch(() => setLesson("missing"));
  }, [params.id]);

  useEffect(() => subscribeCategories(setCategories), []);
  useEffect(() => subscribeGroups(null, setGroups), []);

  const group = useMemo(() => {
    if (!groups || typeof lesson === "string" || !lesson) return null;
    return groups.find((g) => g.id === lesson.groupId) ?? null;
  }, [groups, lesson]);
  const category = useMemo(() => (group ? (categories ?? []).find((c) => c.id === group.categoryId) ?? null : null), [categories, group]);

  useEffect(() => {
    if (typeof lesson === "string" || !lesson) return;
    return subscribeSubcategories(lesson.groupId, setSubcats);
  }, [typeof lesson === "string" ? null : lesson?.groupId]);

  if (lesson === null || !categories || !groups) {
    return (
      <div className="flex justify-center py-16">
        <Spinner size={26} className="text-accent" />
      </div>
    );
  }

  if (lesson === "missing") {
    return (
      <div className="mx-auto max-w-3xl">
        <EmptyState
          icon="info"
          title="Leçon introuvable"
          action={
            <Button variant="secondary" onClick={() => router.back()}>
              Retour
            </Button>
          }
        />
      </div>
    );
  }

  const isAdmin = profile?.role === "admin";
  const isOwnerOfGroup = group?.ownerId === profile?.uid;
  const mine = lesson.authorId === profile?.uid;
  const subName = subcats.find((s) => s.id === lesson.subcategoryId)?.name;
  const groupLink = group && category ? `/categories/${category.slug}/${group.slug}` : "/categories";

  const doSoftDelete = async () => {
    if (!profile) return;
    try {
      await softDeleteLesson(profile, lesson, reason.trim() || (mine ? "Supprimée par son auteur" : "Modération"));
      toast("Leçon masquée", "ok");
      router.push(groupLink);
    } catch {
      toast("Action impossible", "error");
    }
    setDeleteOpen(false);
  };

  const doHardDelete = async () => {
    if (!profile) return;
    try {
      await hardDeleteLesson(profile, lesson);
      toast("Leçon supprimée définitivement", "ok");
      router.push(groupLink);
    } catch {
      toast("Action impossible", "error");
    }
    setDeleteOpen(false);
  };

  return (
    <div className="mx-auto max-w-3xl">
      <nav className="mb-3 flex flex-wrap items-center gap-1 text-[13px] text-muted" aria-label="Fil d'Ariane">
        <Link href="/categories" className="hover:text-accent">
          Catégories
        </Link>
        {category && (
          <>
            <Icon name="right" size={13} />
            <Link href={`/categories/${category.slug}`} className="hover:text-accent">
              {category.name}
            </Link>
          </>
        )}
        {group && (
          <>
            <Icon name="right" size={13} />
            <Link href={groupLink} className="hover:text-accent">
              {group.name}
            </Link>
          </>
        )}
        <Icon name="right" size={13} />
        <span className="font-medium text-ink">Leçon</span>
      </nav>

      <Card className="p-5 sm:p-7">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          {lesson.isPinned && (
            <Badge tone="amber">
              <Icon name="pin" size={11} /> Épinglée
            </Badge>
          )}
          {subName && <Badge tone="neutral">{subName}</Badge>}
          {lesson.deletedAt && <Badge tone="red">Masquée</Badge>}
          {lesson.tags.map((t) => (
            <Badge key={t} tone="blue">
              {t}
            </Badge>
          ))}
        </div>
        <h1 className="text-2xl font-bold text-ink">{lesson.title}</h1>
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px] text-muted">
          <span className="inline-flex items-center gap-1.5">
            <Avatar id={lesson.authorId} name={lesson.authorName} size={22} /> {mine ? "Vous" : lesson.authorName}
          </span>
          <span title={formatDateTime(lesson.createdAt)}>
            {timeAgo(lesson.createdAt)}
            {lesson.editedAt && <span className="ml-1.5 italic">(modifiée {timeAgo(lesson.editedAt)})</span>}
          </span>
          <div className="ml-auto flex items-center gap-1">
            {mine && profile?.status === "active" && (
              <Button variant="ghost" size="sm" onClick={() => setEditorOpen(true)}>
                <Icon name="edit" size={15} /> Modifier
              </Button>
            )}
            {(mine || isAdmin || isOwnerOfGroup) && (
              <Button variant="ghost" size="sm" className="text-danger" onClick={() => setDeleteOpen(true)}>
                <Icon name="trash" size={15} /> Masquer
              </Button>
            )}
            {(isAdmin || isOwnerOfGroup) && (
              <Button
                variant="ghost"
                size="sm"
                onClick={async () => {
                  try {
                    await setLessonPinned(profile!, lesson, !lesson.isPinned);
                    toast(lesson.isPinned ? "Désépinglée" : "Épinglée", "ok");
                  } catch {
                    toast("Action impossible", "error");
                  }
                }}
              >
                <Icon name="pin" size={15} /> {lesson.isPinned ? "Désépingler" : "Épingler"}
              </Button>
            )}
            {isAdmin && lesson.deletedAt && (
              <Button
                variant="ghost"
                size="sm"
                onClick={async () => {
                  try {
                    await restoreLesson(profile!, lesson);
                    toast("Leçon restaurée", "ok");
                  } catch {
                    toast("Action impossible", "error");
                  }
                }}
              >
                <Icon name="refresh" size={15} /> Restaurer
              </Button>
            )}
          </div>
        </div>
        <hr className="my-5 border-line" />
        {lesson.deletedAt ? (
          <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800">
            Cette leçon a été masquée{lesson.deleteReason ? ` — motif : ${lesson.deleteReason}` : ""}.
          </p>
        ) : lesson.bodyMd.trim() ? (
          <Markdown text={lesson.bodyMd} />
        ) : (
          <p className="text-sm italic text-muted">Leçon sans texte — le contenu se trouve dans les pièces jointes ci-dessous.</p>
        )}
      </Card>

      {!lesson.deletedAt && (
        <Card className="mt-4 p-5">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-ink">
            <Icon name="file" size={16} /> Pièces jointes
            {(lesson.attachmentsCount ?? 0) > 0 && <span className="font-normal text-muted">({lesson.attachmentsCount})</span>}
          </h2>
          <AttachmentList lessonId={lesson.id} isAdmin={isAdmin} isGroupOwner={isOwnerOfGroup} canUpload={mine || isAdmin} />
        </Card>
      )}

      <div className="mt-4">
        {group && (
          <Link href={groupLink}>
            <Button variant="secondary" size="sm">
              <Icon name="right" size={14} className="rotate-180" /> Retour au groupe
            </Button>
          </Link>
        )}
      </div>

      {editorOpen && group && category && (
        <LessonEditor
          open={editorOpen}
          onClose={() => setEditorOpen(false)}
          groupId={group.id}
          categoryId={category.id}
          subcategories={subcats}
          existing={lesson}
        />
      )}

      <Modal
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title="Masquer la leçon"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleteOpen(false)}>
              Annuler
            </Button>
            {isAdmin && (
              <Button variant="danger" onClick={doHardDelete} title="Suppression définitive">
                Supprimer définitivement
              </Button>
            )}
            <Button variant="danger" onClick={doSoftDelete}>
              Masquer
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-sm text-slate-700">
          <p>La leçon sera masquée pour tous (restaurable par l&apos;administrateur).</p>
          {!mine && <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} placeholder="Motif (optionnel)" maxLength={200} />}
        </div>
      </Modal>
    </div>
  );
}
