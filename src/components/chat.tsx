"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/contexts/auth";
import { editMessage, markRead, sendMessage, softDeleteMessage, subscribeMessages } from "@/lib/store";
import { cn, formatDateTime, timeAgo } from "@/lib/utils";
import { Avatar, Button, ConfirmDialog, Icon, Modal, Textarea, useToast } from "@/components/ui";
import type { ChatMessage } from "@/lib/types";

const DAY = 86_400_000;

function sameDay(a: number, b: number) {
  return new Date(a).toDateString() === new Date(b).toDateString();
}

function dayLabel(ts: number) {
  const d = new Date(ts);
  const today = new Date();
  if (sameDay(ts, today.getTime())) return "Aujourd'hui";
  if (sameDay(ts, today.getTime() - DAY)) return "Hier";
  return new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric" }).format(d);
}

export function ChatRoom({
  kind,
  groupId,
  subFilter,
  readKey,
  disabled,
  disabledReason,
  canModerate,
  placeholder = "Écrire un message…",
  emptyHint,
  className,
}: {
  kind: "group" | "global";
  groupId?: string;
  subFilter?: string | null;
  readKey?: string;
  disabled?: boolean;
  disabledReason?: string;
  canModerate?: boolean;
  placeholder?: string;
  emptyHint?: string;
  className?: string;
}) {
  const { fbUser, profile } = useAuth();
  const toast = useToast();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<ChatMessage | null>(null);
  const [reason, setReason] = useState("");
  const [sending, setSending] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);

  const key = readKey ?? (kind === "group" ? groupId : "global");

  useEffect(() => {
    if (!fbUser) return;
    return subscribeMessages(kind, groupId ?? null, setMessages);
  }, [fbUser, kind, groupId]);

  // filtered view for group chats with a subcategory selected
  const visible = useMemo(() => {
    if (kind === "group" && subFilter) return messages.filter((m) => m.subcategoryId === subFilter);
    return messages;
  }, [messages, kind, subFilter]);

  // mark read: on open, on visibility, and whenever unseen messages arrive while visible
  const lastReadAt = (profile?.readState ?? {})[key ?? ""] ?? 0;
  const latestAt = visible.length ? visible[visible.length - 1].createdAt : 0;
  useEffect(() => {
    if (!fbUser || !key) return;
    const mark = () => {
      if (document.visibilityState !== "visible") return;
      if (latestAt && latestAt <= ((profile?.readState ?? {})[key] ?? 0)) return;
      markRead(fbUser.uid, key).catch(() => {});
    };
    mark();
    const onVis = () => document.visibilityState === "visible" && mark();
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fbUser, key, latestAt, lastReadAt]);

  // auto-scroll
  const onScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (stickRef.current) el.scrollTop = el.scrollHeight;
  }, [visible]);

  const send = async () => {
    const body = draft.trim();
    if (!body || !profile || disabled || sending) return;
    setSending(true);
    try {
      await sendMessage(profile, kind, body.slice(0, 2000), { groupId, subcategoryId: kind === "group" ? subFilter ?? null : null });
      setDraft("");
      stickRef.current = true;
    } catch {
      toast("Envoi impossible", "error");
    }
    setSending(false);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  };

  const saveEdit = async () => {
    if (!editingId) return;
    const body = editDraft.trim();
    if (body) {
      try {
        await editMessage(kind, editingId, body.slice(0, 2000));
      } catch {
        toast("Modification impossible", "error");
      }
    }
    setEditingId(null);
  };

  const confirmDelete = async () => {
    if (!deleteTarget || !profile) return;
    try {
      await softDeleteMessage(profile, kind, deleteTarget, reason.trim() || (deleteTarget.authorId === profile.uid ? "Supprimé par son auteur" : "Modération"));
    } catch {
      toast("Suppression impossible", "error");
    }
    setDeleteTarget(null);
    setReason("");
  };

  if (!fbUser) return null;

  return (
    <div className={cn("flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-card", className)}>
      <div ref={scrollRef} onScroll={onScroll} className="flex-1 space-y-1 overflow-y-auto px-4 py-3">
        {visible.length === 0 && (
          <p className="py-10 text-center text-sm text-muted">{disabledReason ?? emptyHint ?? "Aucun message pour l'instant."}</p>
        )}
        {visible.map((m, i) => {
          const prev = visible[i - 1];
          const newDay = !prev || !sameDay(prev.createdAt, m.createdAt);
          const mine = m.authorId === fbUser.uid;
          const deleted = m.deletedAt != null;
          return (
            <React.Fragment key={m.id}>
              {newDay && (
                <div className="my-3 flex items-center gap-3">
                  <span className="h-px flex-1 bg-line" />
                  <span className="text-[11px] font-medium text-muted">{dayLabel(m.createdAt)}</span>
                  <span className="h-px flex-1 bg-line" />
                </div>
              )}
              <div className={cn("group flex gap-2.5 py-1", mine && "flex-row-reverse")}>
                <Avatar id={m.authorId} name={m.authorName} size={30} />
                <div className={cn("max-w-[82%] min-w-0", mine && "flex flex-col items-end")}>
                  <div className="mb-0.5 flex items-baseline gap-2 px-1">
                    <span className="text-[12px] font-semibold text-ink">{mine ? "Vous" : m.authorName}</span>
                    <time className="text-[10px] text-muted" title={formatDateTime(m.createdAt)}>
                      {timeAgo(m.createdAt)}
                      {!deleted && m.editedAt && <span className="ml-1 italic">(modifié)</span>}
                    </time>
                  </div>
                  {deleted ? (
                    <div className="rounded-2xl border border-dashed border-line bg-slate-50 px-3.5 py-2 text-[13px] italic text-muted">
                      Message supprimé{m.deleteReason ? ` — ${m.deleteReason}` : ""}
                    </div>
                  ) : editingId === m.id ? (
                    <div className="w-full min-w-[220px] space-y-2">
                      <Textarea value={editDraft} onChange={(e) => setEditDraft(e.target.value)} rows={2} autoFocus maxLength={2000} />
                      <div className="flex justify-end gap-2">
                        <Button size="sm" variant="ghost" onClick={() => setEditingId(null)}>
                          Annuler
                        </Button>
                        <Button size="sm" onClick={saveEdit}>
                          Enregistrer
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div
                      className={cn(
                        "rounded-2xl px-3.5 py-2 text-[14px] leading-relaxed whitespace-pre-wrap break-words",
                        mine ? "bg-accent text-white" : "bg-slate-100 text-slate-800"
                      )}
                    >
                      {m.body}
                    </div>
                  )}
                  {!deleted && !disabled && (mine || canModerate) && editingId !== m.id && (
                    <div className={cn("mt-0.5 flex gap-1 px-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100", mine && "flex-row-reverse")}>
                      {mine && (
                        <button
                          className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-accent"
                          aria-label="Modifier"
                          onClick={() => {
                            setEditingId(m.id);
                            setEditDraft(m.body);
                          }}
                        >
                          <Icon name="edit" size={14} />
                        </button>
                      )}
                      <button
                        className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-danger"
                        aria-label="Supprimer"
                        onClick={() => setDeleteTarget(m)}
                      >
                        <Icon name="trash" size={14} />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </React.Fragment>
          );
        })}
      </div>

      <div className="border-t border-line p-3">
        {disabled ? (
          <p className="py-2 text-center text-sm text-muted">{disabledReason ?? "Discussion en lecture seule."}</p>
        ) : (
          <div className="flex items-end gap-2">
            <Textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={onKeyDown}
              rows={1}
              maxLength={2000}
              placeholder={placeholder}
              className="max-h-32 min-h-[42px] resize-none"
              aria-label="Votre message"
            />
            <Button onClick={send} loading={sending} disabled={!draft.trim()} className="h-[42px] px-3.5" aria-label="Envoyer">
              <Icon name="send" size={17} />
            </Button>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={!!deleteTarget}
        onClose={() => {
          setDeleteTarget(null);
          setReason("");
        }}
        onConfirm={confirmDelete}
        title="Supprimer le message"
        message={
          <div className="space-y-3">
            <p>Ce message sera masqué pour tous (« Message supprimé »).</p>
            {deleteTarget && deleteTarget.authorId !== fbUser.uid && (
              <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} placeholder="Motif (optionnel)" maxLength={200} />
            )}
          </div>
        }
        confirmLabel="Supprimer"
        danger
      />
    </div>
  );
}
