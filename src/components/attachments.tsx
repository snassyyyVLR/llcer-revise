"use client";

import React, { useEffect, useRef, useState } from "react";
import { useAuth } from "@/contexts/auth";
import { deleteAttachment, fetchAttachmentBlob, subscribeAttachments, uploadAttachment, validateAttachmentFile } from "@/lib/store";
import { ATTACHMENT_ALLOWED_EXT, ATTACHMENT_MAX_PER_LESSON, attachmentExt } from "@/lib/constants";
import { downloadBlob, formatFileSize, cn } from "@/lib/utils";
import { Button, ConfirmDialog, Icon, useToast } from "@/components/ui";
import type { AttachmentMeta } from "@/lib/types";

const EXT_TONES: Record<string, string> = {
  pdf: "bg-red-50 text-red-700 border-red-200",
  doc: "bg-blue-50 text-blue-700 border-blue-200",
  docx: "bg-blue-50 text-blue-700 border-blue-200",
  odt: "bg-blue-50 text-blue-700 border-blue-200",
  txt: "bg-slate-100 text-slate-600 border-slate-200",
  ppt: "bg-amber-50 text-amber-700 border-amber-200",
  pptx: "bg-amber-50 text-amber-700 border-amber-200",
  odp: "bg-amber-50 text-amber-700 border-amber-200",
};

export function FileBadge({ nom }: { nom: string }) {
  const ext = attachmentExt(nom);
  return (
    <span
      className={cn(
        "inline-flex h-6 min-w-[2.75rem] shrink-0 items-center justify-center rounded-md border px-1.5 text-[10px] font-bold uppercase tracking-wide",
        EXT_TONES[ext] ?? "bg-slate-100 text-slate-600 border-slate-200"
      )}
    >
      {ext || "fichier"}
    </span>
  );
}

function ProgressBar({ done, total }: { done: number; total: number }) {
  const pct = Math.min(100, Math.round((done / Math.max(1, total)) * 100));
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${pct}%` }} />
    </div>
  );
}

function AddFilesInput({ onPick, disabled }: { onPick: (files: FileList | null) => void; disabled?: boolean }) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <label
      className={cn(
        "flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-line bg-slate-50/60 px-4 py-3 text-sm text-muted transition-colors hover:border-accent hover:bg-accent/5 hover:text-accent",
        disabled && "pointer-events-none opacity-50"
      )}
    >
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={ATTACHMENT_ALLOWED_EXT.map((e) => `.${e}`).join(",")}
        className="sr-only"
        onChange={(e) => {
          onPick(e.target.files);
          if (inputRef.current) inputRef.current.value = "";
        }}
      />
      <Icon name="plus" size={16} />
      Ajouter des fichiers
      <span className="hidden text-[11px] sm:inline">
        ({ATTACHMENT_ALLOWED_EXT.map((e) => e.toUpperCase()).join(", ")} — 20&nbsp;Mo max)
      </span>
    </label>
  );
}

function validateList(files: ArrayLike<File>, currentCount: number, toast: (m: string, t?: "ok" | "error") => void): File[] {
  const out: File[] = [];
  for (const f of Array.from(files)) {
    if (currentCount + out.length >= ATTACHMENT_MAX_PER_LESSON) {
      toast(`Maximum ${ATTACHMENT_MAX_PER_LESSON} pièces jointes par leçon`, "error");
      break;
    }
    const invalid = validateAttachmentFile(f);
    if (invalid) {
      toast(`${f.name} — ${invalid}`, "error");
      continue;
    }
    out.push(f);
  }
  return out;
}

/** Panneau complet, une fois la leçon créée : liste en direct + envoi/téléchargement/suppression. */
export function AttachmentList({
  lessonId,
  isAdmin,
  isGroupOwner,
  canUpload,
}: {
  lessonId: string;
  isAdmin: boolean;
  isGroupOwner: boolean;
  canUpload?: boolean;
}) {
  const { profile } = useAuth();
  const toast = useToast();
  const [atts, setAtts] = useState<AttachmentMeta[] | null>(null);
  const [busy, setBusy] = useState<{ kind: "up" | "dl"; id: string; done: number; total: number } | null>(null);
  const [toDelete, setToDelete] = useState<AttachmentMeta | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);

  useEffect(() => subscribeAttachments(lessonId, setAtts, () => setAtts([])), [lessonId]);

  const pick = async (files: FileList | null) => {
    if (!files?.length || !profile || busy) return;
    const valid = validateList(files, atts?.length ?? 0, toast);
    for (const f of valid) {
      try {
        setBusy({ kind: "up", id: f.name, done: 0, total: 1 });
        await uploadAttachment(profile, lessonId, f, (done, total) => setBusy({ kind: "up", id: f.name, done, total }));
      } catch {
        toast(`${f.name} — envoi impossible`, "error");
      }
    }
    setBusy(null);
  };

  const doDownload = async (att: AttachmentMeta) => {
    if (busy) return;
    try {
      setBusy({ kind: "dl", id: att.id, done: 0, total: att.chunks });
      const blob = await fetchAttachmentBlob(lessonId, att, (done, total) => setBusy({ kind: "dl", id: att.id, done, total }));
      downloadBlob(att.nom, blob);
    } catch {
      toast("Téléchargement impossible", "error");
    }
    setBusy(null);
  };

  const doDelete = async () => {
    if (!toDelete || !profile) return;
    const att = toDelete;
    setConfirmLoading(true);
    try {
      await deleteAttachment(profile, lessonId, att);
      toast("Pièce jointe supprimée", "ok");
    } catch {
      toast("Suppression impossible", "error");
    }
    setConfirmLoading(false);
    setToDelete(null);
  };

  const empty = atts !== null && atts.length === 0;

  return (
    <div className="space-y-2">
      {empty && (
        <p className="rounded-xl border border-dashed border-line bg-white/60 px-4 py-3 text-sm text-muted">
          Aucune pièce jointe pour l&apos;instant.
        </p>
      )}
      {atts !== null && atts.length > 0 && (
        <ul className="divide-y divide-line rounded-xl border border-line bg-white">
          {atts.map((att) => {
            const mine = profile?.uid === att.uploadedBy;
            const canDelete = mine || isAdmin || isGroupOwner;
            const active = busy !== null && (busy.id === att.id || (busy.kind === "up" && busy.id === att.nom));
            return (
              <li key={att.id} className="flex items-center gap-3 px-3 py-2.5">
                <FileBadge nom={att.nom} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-ink">{att.nom}</p>
                  <p className="text-[11px] text-muted">
                    {formatFileSize(att.taille)} · {mine ? "vous" : att.uploaderName}
                  </p>
                  {active && busy && (
                    <div className="mt-1.5 max-w-56">
                      <ProgressBar done={busy.done} total={busy.total} />
                    </div>
                  )}
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => doDownload(att)}
                  disabled={busy !== null}
                  aria-label={`Télécharger ${att.nom}`}
                  title={`Télécharger ${att.nom}`}
                >
                  <Icon name="download" size={15} />
                  <span className="hidden sm:inline">Télécharger</span>
                </Button>
                {canDelete && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="text-danger"
                    aria-label={`Supprimer ${att.nom}`}
                    title="Supprimer"
                    onClick={() => setToDelete(att)}
                    disabled={busy !== null}
                  >
                    <Icon name="trash" size={15} />
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {canUpload && <AddFilesInput onPick={pick} disabled={busy !== null} />}
      <ConfirmDialog
        open={toDelete !== null}
        onClose={() => setToDelete(null)}
        onConfirm={doDelete}
        title="Supprimer la pièce jointe"
        message={
          <>
            «&nbsp;<span className="font-medium text-ink">{toDelete?.nom}</span>&nbsp;» sera définitivement supprimée pour tous les membres.
          </>
        }
        confirmLabel="Supprimer"
        danger
        loading={confirmLoading}
      />
    </div>
  );
}

/** Files sélectionnés avant la création de la leçon (envoyés après l'enregistrement). */
export function StagedAttachments({ staged, onStagedChange }: { staged: File[]; onStagedChange: (files: File[]) => void }) {
  const toast = useToast();
  const pick = (files: FileList | null) => {
    if (!files?.length) return;
    onStagedChange([...staged, ...validateList(files, staged.length, toast)]);
  };
  return (
    <div className="space-y-2">
      {staged.length > 0 && (
        <ul className="divide-y divide-line rounded-xl border border-line bg-white">
          {staged.map((f, idx) => (
            <li key={`${f.name}-${idx}`} className="flex items-center gap-3 px-3 py-2">
              <FileBadge nom={f.name} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-ink">{f.name}</p>
                <p className="text-[11px] text-muted">{formatFileSize(f.size)}</p>
              </div>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Retirer ${f.name}`}
                title="Retirer"
                onClick={() => onStagedChange(staged.filter((_, i) => i !== idx))}
              >
                <Icon name="x" size={15} />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <AddFilesInput onPick={pick} />
      <p className="text-[11px] text-muted">Les fichiers seront envoyés à la publication de la leçon.</p>
    </div>
  );
}
