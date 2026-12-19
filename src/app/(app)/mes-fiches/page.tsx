"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/contexts/auth";
import { deleteSheet, subscribeMySheets, updateSheet } from "@/lib/store";
import { Markdown } from "@/lib/markdown";
import { Badge, Button, Card, ConfirmDialog, EmptyState, Icon, Modal, PageHeader, Spinner, Textarea, useToast } from "@/components/ui";
import { copyText, downloadFile, formatDate } from "@/lib/utils";
import { SHEET_TEMPLATES } from "@/lib/constants";
import type { RevisionSheet } from "@/lib/types";

function templateLabel(id: string): string {
  return SHEET_TEMPLATES.find((t) => t.id === id)?.label ?? id;
}

export default function MesFichesPage() {
  const { profile, settings } = useAuth();
  const toast = useToast();
  const [sheets, setSheets] = useState<RevisionSheet[] | null>(null);
  const [viewing, setViewing] = useState<RevisionSheet | null>(null);
  const [editing, setEditing] = useState(false);
  const [editContent, setEditContent] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<RevisionSheet | null>(null);

  useEffect(() => {
    if (!profile) return;
    return subscribeMySheets(profile.uid, setSheets);
  }, [profile?.uid]);

  if (!profile) return null;

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="Mes fiches de révision"
        subtitle={settings.aiEnabled ? "Générées avec la clé du site ou la vôtre, stockées ici" : "Fonctionnalité IA désactivée"}
        actions={
          <Link href="/mes-fiches/nouvelle">
            <Button disabled={!settings.aiEnabled}>
              <Icon name="sparkle" size={16} /> Nouvelle fiche
            </Button>
          </Link>
        }
      />

      {sheets == null ? (
        <div className="flex justify-center py-16">
          <Spinner size={26} className="text-accent" />
        </div>
      ) : sheets.length === 0 ? (
        <EmptyState
          icon="sparkle"
          title="Aucune fiche pour l'instant"
          hint="Générez votre première fiche à partir des leçons d'un de vos groupes."
          action={
            settings.aiEnabled ? (
              <Link href="/mes-fiches/nouvelle">
                <Button>
                  <Icon name="sparkle" size={16} /> Générer une fiche
                </Button>
              </Link>
            ) : undefined
          }
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {sheets.map((s) => (
            <Card key={s.id} className="flex h-full flex-col p-4">
              <div className="mb-1.5 flex items-start justify-between gap-2">
                <h3 className="min-w-0 flex-1 truncate font-semibold text-ink">{s.title}</h3>
                <Badge tone="purple">{templateLabel(s.template)}</Badge>
              </div>
              <p className="mb-1 text-[11px] text-muted">
                {formatDate(s.createdAt)} · {s.model}
              </p>
              <p className="mb-3 line-clamp-3 text-[13px] text-muted">{s.contentMd.slice(0, 200)}</p>
              <div className="mt-auto flex items-center gap-1.5 pt-1">
                <Button
                  size="sm"
                  variant="soft"
                  onClick={() => {
                    setViewing(s);
                    setEditing(false);
                  }}
                >
                  <Icon name="eye" size={14} /> Voir
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label="Copier"
                  onClick={async () => {
                    const ok = await copyText(s.contentMd);
                    toast(ok ? "Copié" : "Copie impossible", ok ? "ok" : "error");
                  }}
                >
                  <Icon name="copy" size={14} />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label="Télécharger"
                  onClick={() => downloadFile(`${s.title.replace(/[^\w-]+/g, "_")}.md`, s.contentMd, "text/markdown;charset=utf-8")}
                >
                  <Icon name="download" size={14} />
                </Button>
                <Button size="sm" variant="ghost" className="ml-auto text-danger" aria-label="Supprimer" onClick={() => setDeleteTarget(s)}>
                  <Icon name="trash" size={14} />
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* View / edit modal */}
      <Modal open={!!viewing} onClose={() => setViewing(null)} wide title={viewing?.title ?? ""}>
        {viewing && (
          <div className="space-y-4">
            {!editing ? (
              <div className="max-h-[55vh] overflow-y-auto rounded-xl border border-line bg-white p-4">
                <Markdown text={viewing.contentMd} />
              </div>
            ) : (
              <Textarea value={editContent} onChange={(e) => setEditContent(e.target.value)} rows={16} className="font-mono text-[13px]" />
            )}
            <div className="flex flex-wrap justify-end gap-2">
              {editing ? (
                <>
                  <Button variant="secondary" onClick={() => setEditing(false)}>
                    Annuler
                  </Button>
                  <Button
                    onClick={async () => {
                      try {
                        await updateSheet(viewing.id, { contentMd: editContent, title: viewing.title });
                        setSheets((prev) => prev?.map((s) => (s.id === viewing.id ? { ...s, contentMd: editContent } : s)) ?? prev);
                        setViewing({ ...viewing, contentMd: editContent });
                        setEditing(false);
                        toast("Fiche mise à jour", "ok");
                      } catch {
                        toast("Enregistrement impossible", "error");
                      }
                    }}
                  >
                    Enregistrer
                  </Button>
                </>
              ) : (
                <>
                  <Button variant="secondary" onClick={() => setEditing(true)}>
                    <Icon name="edit" size={15} /> Modifier
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={async () => {
                      const ok = await copyText(viewing.contentMd);
                      toast(ok ? "Copié" : "Copie impossible", ok ? "ok" : "error");
                    }}
                  >
                    <Icon name="copy" size={15} /> Copier
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => downloadFile(`${viewing.title.replace(/[^\w-]+/g, "_")}.md`, viewing.contentMd, "text/markdown;charset=utf-8")}
                  >
                    <Icon name="download" size={15} /> .md
                  </Button>
                </>
              )}
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          try {
            await deleteSheet(deleteTarget.id);
            toast("Fiche supprimée", "ok");
          } catch {
            toast("Suppression impossible", "error");
          }
          setDeleteTarget(null);
          setViewing(null);
        }}
        title="Supprimer la fiche"
        message={<p>« {deleteTarget?.title} » sera définitivement supprimée de votre espace personnel.</p>}
        confirmLabel="Supprimer"
        danger
      />
    </div>
  );
}
