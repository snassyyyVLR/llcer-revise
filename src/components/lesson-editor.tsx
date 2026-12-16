"use client";

import React, { useRef, useState } from "react";
import { useAuth } from "@/contexts/auth";
import { createLesson, updateLesson, uploadAttachment } from "@/lib/store";
import { Markdown } from "@/lib/markdown";
import { Button, Field, Icon, Input, Modal, Select, Textarea, useToast } from "@/components/ui";
import { AttachmentList, StagedAttachments } from "@/components/attachments";
import type { Lesson, Subcategory } from "@/lib/types";

function ToolbarButton({ label, title, onClick }: { label: React.ReactNode; title: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-label={title}
      className="flex h-8 min-w-8 items-center justify-center rounded-lg px-1.5 text-[13px] font-medium text-slate-600 hover:bg-slate-100 hover:text-ink"
    >
      {label}
    </button>
  );
}

export function LessonEditor({
  open,
  onClose,
  groupId,
  categoryId,
  subcategories,
  existing,
  defaultSubId = null,
}: {
  open: boolean;
  onClose: () => void;
  groupId: string;
  categoryId: string;
  subcategories: Subcategory[];
  existing?: Lesson | null;
  defaultSubId?: string | null;
}) {
  const { profile } = useAuth();
  const toast = useToast();
  const [title, setTitle] = useState(existing?.title ?? "");
  const [subId, setSubId] = useState<string>(existing?.subcategoryId ?? defaultSubId ?? "");
  const [tags, setTags] = useState((existing?.tags ?? []).join(", "));
  const [body, setBody] = useState(existing?.bodyMd ?? "");
  const [staged, setStaged] = useState<File[]>([]);
  const [showPreview, setShowPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const fileOnly = existing ? (existing.attachmentsCount ?? 0) > 0 : staged.length > 0;

  const wrap = (before: string, after = before) => {
    const ta = taRef.current;
    if (!ta) return;
    const { selectionStart: s, selectionEnd: e, value } = ta;
    const sel = value.slice(s, e) || "texte";
    const next = `${value.slice(0, s)}${before}${sel}${after}${value.slice(e)}`;
    setBody(next);
    requestAnimationFrame(() => {
      ta.focus();
      ta.selectionStart = s + before.length;
      ta.selectionEnd = s + before.length + sel.length;
    });
  };

  const prefixLine = (prefix: string) => {
    const ta = taRef.current;
    if (!ta) return;
    const { selectionStart: s, value } = ta;
    const lineStart = value.lastIndexOf("\n", s - 1) + 1;
    const next = `${value.slice(0, lineStart)}${prefix}${value.slice(lineStart)}`;
    setBody(next);
    requestAnimationFrame(() => {
      ta.focus();
      ta.selectionStart = ta.selectionEnd = s + prefix.length;
    });
  };

  const save = async () => {
    if (!profile || !title.trim() || busy) return;
    if (!body.trim() && staged.length === 0 && (existing?.attachmentsCount ?? 0) === 0) return;
    setBusy(true);
    try {
      const tagList = tags
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 8);
      if (existing) {
        await updateLesson(profile, existing.id, { title: title.trim(), bodyMd: body, tags: tagList, subcategoryId: subId || null });
        toast("Leçon modifiée", "ok");
      } else {
        const createdId = await createLesson(profile, {
          groupId,
          categoryId,
          subcategoryId: subId || null,
          title: title.trim(),
          bodyMd: body,
          tags: tagList,
        });
        let failed = 0;
        for (const f of staged) {
          try {
            await uploadAttachment(profile, createdId, f);
          } catch {
            failed++;
          }
        }
        if (failed > 0) {
          toast(`Leçon publiée, mais ${failed} fichier${failed > 1 ? "s" : ""} n'ont pas pu être joints`, "error");
        } else {
          toast("Leçon publiée", "ok");
        }
      }
      onClose();
    } catch {
      toast("Enregistrement impossible", "error");
    }
    setBusy(false);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title={existing ? "Modifier la leçon" : "Nouvelle leçon"}
      footer={
        <>
          <Button variant="ghost" onClick={() => setShowPreview((v) => !v)} className="mr-auto" type="button">
            <Icon name="eye" size={16} />
            {showPreview ? "Éditer" : "Aperçu"}
          </Button>
          <Button variant="secondary" onClick={onClose} type="button">
            Annuler
          </Button>
          <Button onClick={save} loading={busy} disabled={!title.trim() || (!body.trim() && !fileOnly)} type="button">
            {existing ? "Enregistrer" : "Publier"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Titre" required>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={150} placeholder="Ex. : Le passé composé vs imparfait" />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          {subcategories.length > 0 && (
            <Field label="Sous-catégorie">
              <Select value={subId} onChange={(e) => setSubId(e.target.value)}>
                <option value="">Aucune</option>
                {subcategories.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <Field label="Tags" hint="Séparés par des virgules">
            <Input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="grammaire, prétérit" />
          </Field>
        </div>

        <Field
          label="Pièces jointes"
          hint="PDF, Word, PowerPoint, OpenDocument, TXT — 20 Mo max par fichier"
        >
          {existing ? (
            <AttachmentList lessonId={existing.id} isAdmin={profile?.role === "admin"} isGroupOwner={false} canUpload />
          ) : (
            <StagedAttachments staged={staged} onStagedChange={setStaged} />
          )}
        </Field>

        <div className={showPreview ? "hidden sm:block" : ""}>
          <div className="mb-1.5 flex flex-wrap items-center gap-0.5 rounded-xl border border-line bg-slate-50 px-1 py-1">
            <ToolbarButton label={<strong>G</strong>} title="Gras" onClick={() => wrap("**")} />
            <ToolbarButton label={<em>I</em>} title="Italique" onClick={() => wrap("*")} />
            <ToolbarButton label="S" title="Barré" onClick={() => wrap("~~")} />
            <ToolbarButton label={<code>‹›</code>} title="Code" onClick={() => wrap("`")} />
            <ToolbarButton label="H2" title="Titre" onClick={() => prefixLine("## ")} />
            <ToolbarButton label="H3" title="Sous-titre" onClick={() => prefixLine("### ")} />
            <ToolbarButton label="• Liste" title="Liste à puces" onClick={() => prefixLine("- ")} />
            <ToolbarButton label="1. Liste" title="Liste numérotée" onClick={() => prefixLine("1. ")} />
            <ToolbarButton label="❝" title="Citation" onClick={() => prefixLine("> ")} />
            <ToolbarButton
              label="Tableau"
              title="Tableau"
              onClick={() => wrap("\n| Colonne 1 | Colonne 2 |\n| --- | --- |\n| Cellule A | Cellule B |\n", "")}
            />
            <ToolbarButton label="Lien" title="Lien" onClick={() => wrap("[", "](https://)")} />
            <ToolbarButton label="{ }" title="Bloc de code" onClick={() => wrap("\n```\n", "\n```\n")} />
          </div>
          <Textarea
            ref={taRef}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={14}
            className="font-mono text-[13px] leading-relaxed"
            placeholder="Écrivez la leçon en markdown…"
            aria-label="Contenu de la leçon"
          />
          <p className="mt-1 text-right text-[11px] text-muted">{body.length} caractères</p>
        </div>

        {showPreview && (
          <div className="max-h-[50vh] overflow-y-auto rounded-xl border border-line bg-white p-4">
            {body.trim() ? <Markdown text={body} /> : <p className="text-sm text-muted">Aperçu vide.</p>}
          </div>
        )}
      </div>
    </Modal>
  );
}
