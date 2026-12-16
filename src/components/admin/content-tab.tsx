"use client";

import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/contexts/auth";
import {
  deleteSubcategory,
  hardDeleteLesson,
  restoreLesson,
  softDeleteLesson,
  softDeleteMessage,
  subscribeCategories,
  subscribeGroups,
  subscribeSubcategoriesAll,
  hardDeleteMessage,
  restoreMessage,
} from "@/lib/store";
import { Badge, Button, Icon, Modal, Spinner, Textarea, useToast } from "@/components/ui";
import { excerpt, timeAgo } from "@/lib/utils";
import type { Category, ChatMessage, Group, Lesson, Subcategory } from "@/lib/types";
import { collection, getDocs, limit, orderBy, query } from "firebase/firestore";
import { db } from "@/lib/firebase";

type Kind = "lessons" | "messages" | "subcategories";

export default function ContentTab() {
  const { profile: me } = useAuth();
  const toast = useToast();
  const [kind, setKind] = useState<Kind>("lessons");
  const [groups, setGroups] = useState<Group[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [subcats, setSubcats] = useState<Subcategory[]>([]);
  const [lessons, setLessons] = useState<Lesson[] | null>(null);
  const [gMessages, setGMessages] = useState<ChatMessage[]>([]);
  const [globalMessages, setGlobalMessages] = useState<ChatMessage[]>([]);
  const [reasonTarget, setReasonTarget] = useState<{ type: "lesson" | "message"; item: Lesson | ChatMessage; collection: "lessons" | "group" | "global" } | null>(null);
  const [reason, setReason] = useState("");

  useEffect(() => subscribeGroups(null, setGroups), []);
  useEffect(() => subscribeCategories(setCategories), []);
  useEffect(() => subscribeSubcategoriesAll(setSubcats), []);

  useEffect(() => {
    getDocs(query(collection(db, "lessons"), orderBy("createdAt", "desc"), limit(80)))
      .then((qs) => setLessons(qs.docs.map((d) => ({ id: d.id, ...d.data() }) as Lesson)))
      .catch(() => setLessons([]));
  }, [reasonTarget]);

  const loadMessages = async () => {
    try {
      const g = await getDocs(query(collection(db, "groupMessages"), orderBy("createdAt", "desc"), limit(80)));
      setGMessages(g.docs.map((d) => ({ id: d.id, ...d.data() }) as ChatMessage));
      const gl = await getDocs(query(collection(db, "globalMessages"), orderBy("createdAt", "desc"), limit(80)));
      setGlobalMessages(gl.docs.map((d) => ({ id: d.id, ...d.data() }) as ChatMessage));
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (kind === "messages") loadMessages();
  }, [kind, reasonTarget]);

  const groupById = useMemo(() => new Map(groups.map((g) => [g.id, g])), [groups]);
  const messages = useMemo(() => [...gMessages, ...globalMessages].sort((a, b) => b.createdAt - a.createdAt), [gMessages, globalMessages]);

  const doSoft = async () => {
    if (!reasonTarget || !me) return;
    try {
      if (reasonTarget.type === "lesson") {
        await softDeleteLesson(me, reasonTarget.item as Lesson, reason.trim() || "Modération");
      } else {
        await softDeleteMessage(me, reasonTarget.collection === "global" ? "global" : "group", reasonTarget.item as ChatMessage, reason.trim() || "Modération");
      }
      toast("Contenu masqué", "ok");
    } catch {
      toast("Action impossible", "error");
    }
    setReasonTarget(null);
    setReason("");
  };

  return (
    <div className="space-y-4">
      <div className="flex gap-1 rounded-xl bg-slate-100 p-1">
        {[
          { id: "lessons", label: "Leçons" },
          { id: "messages", label: "Messages" },
          { id: "subcategories", label: "Sous-catégories" },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setKind(t.id as Kind)}
            className={`flex-1 rounded-lg px-3 py-1.5 text-sm font-medium ${kind === t.id ? "bg-white text-ink shadow-sm" : "text-muted hover:text-ink"}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {kind === "lessons" && (
        <div className="overflow-x-auto rounded-2xl border border-line bg-surface shadow-card">
          <table className="w-full min-w-[720px] text-[13px]">
            <thead>
              <tr className="border-b border-line bg-slate-50 text-left text-[12px] text-muted">
                <th className="px-4 py-2.5 font-medium">Titre</th>
                <th className="px-3 py-2.5 font-medium">Groupe</th>
                <th className="px-3 py-2.5 font-medium">Auteur</th>
                <th className="px-3 py-2.5 font-medium">Date</th>
                <th className="px-3 py-2.5 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {(lessons ?? []).map((l) => (
                <tr key={l.id} className="border-b border-line/60 last:border-0 hover:bg-slate-50/60">
                  <td className="max-w-[260px] px-4 py-2.5">
                    <p className="truncate font-medium text-ink">
                      {l.title} {l.deletedAt && <Badge tone="red">masquée</Badge>}
                    </p>
                    <p className="truncate text-[11px] text-muted">{excerpt(l.bodyMd, 90)}</p>
                  </td>
                  <td className="px-3 py-2.5 text-muted">{groupById.get(l.groupId)?.name ?? "—"}</td>
                  <td className="px-3 py-2.5 text-muted">{l.authorName}</td>
                  <td className="px-3 py-2.5 text-muted">{timeAgo(l.createdAt)}</td>
                  <td className="px-3 py-2.5">
                    <div className="flex justify-end gap-1">
                      {l.deletedAt ? (
                        <>
                          <Button size="sm" variant="ghost" title="Restaurer" onClick={async () => { if (!me) return; try { await restoreLesson(me, l); toast("Leçon restaurée", "ok"); } catch { toast("Action impossible", "error"); } }}>
                            <Icon name="refresh" size={14} />
                          </Button>
                          <Button size="sm" variant="ghost" className="text-danger" title="Supprimer définitivement" onClick={async () => { if (!me) return; try { await hardDeleteLesson(me, l); toast("Supprimée", "ok"); } catch { toast("Action impossible", "error"); } }}>
                            <Icon name="trash" size={14} />
                          </Button>
                        </>
                      ) : (
                        <Button size="sm" variant="ghost" title="Masquer" onClick={() => setReasonTarget({ type: "lesson", item: l, collection: "lessons" })}>
                          <Icon name="eye" size={14} />
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {lessons == null && (
            <div className="flex justify-center py-10">
              <Spinner size={22} className="text-accent" />
            </div>
          )}
        </div>
      )}

      {kind === "messages" && (
        <div className="overflow-x-auto rounded-2xl border border-line bg-surface shadow-card">
          <table className="w-full min-w-[720px] text-[13px]">
            <thead>
              <tr className="border-b border-line bg-slate-50 text-left text-[12px] text-muted">
                <th className="px-4 py-2.5 font-medium">Message</th>
                <th className="px-3 py-2.5 font-medium">Destination</th>
                <th className="px-3 py-2.5 font-medium">Auteur</th>
                <th className="px-3 py-2.5 font-medium">Date</th>
                <th className="px-3 py-2.5 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {messages.map((m) => (
                <tr key={`${m.groupId ?? "global"}-${m.id}`} className="border-b border-line/60 last:border-0 hover:bg-slate-50/60">
                  <td className="max-w-[280px] px-4 py-2.5">
                    <p className="truncate text-ink">
                      {m.deletedAt ? <span className="italic text-muted">Message supprimé</span> : excerpt(m.body, 100)}
                    </p>
                  </td>
                  <td className="px-3 py-2.5 text-muted">{m.groupId ? `Groupe · ${groupById.get(m.groupId)?.name ?? "?"}` : "Chat global"}</td>
                  <td className="px-3 py-2.5 text-muted">{m.authorName}</td>
                  <td className="px-3 py-2.5 text-muted">{timeAgo(m.createdAt)}</td>
                  <td className="px-3 py-2.5">
                    <div className="flex justify-end gap-1">
                      {m.deletedAt ? (
                        <Button size="sm" variant="ghost" title="Restaurer" onClick={async () => { if (!me) return; try { await restoreMessage(me, m.groupId ? "group" : "global", m); toast("Message restauré", "ok"); await loadMessages(); } catch { toast("Action impossible", "error"); } }}>
                          <Icon name="refresh" size={14} />
                        </Button>
                      ) : (
                        <Button size="sm" variant="ghost" title="Masquer" onClick={() => setReasonTarget({ type: "message", item: m, collection: m.groupId ? "group" : "global" })}>
                          <Icon name="eye" size={14} />
                        </Button>
                      )}
                      <Button size="sm" variant="ghost" className="text-danger" title="Supprimer définitivement" onClick={async () => { if (!me) return; try { await hardDeleteMessage(me, m.groupId ? "group" : "global", m); toast("Supprimé", "ok"); await loadMessages(); } catch { toast("Action impossible", "error"); } }}>
                        <Icon name="trash" size={14} />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
              {messages.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-muted">
                    Aucun message récent.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {kind === "subcategories" && (
        <div className="overflow-x-auto rounded-2xl border border-line bg-surface shadow-card">
          <table className="w-full min-w-[560px] text-[13px]">
            <thead>
              <tr className="border-b border-line bg-slate-50 text-left text-[12px] text-muted">
                <th className="px-4 py-2.5 font-medium">Nom</th>
                <th className="px-3 py-2.5 font-medium">Groupe</th>
                <th className="px-3 py-2.5 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {subcats.map((s) => (
                <tr key={s.id} className="border-b border-line/60 last:border-0 hover:bg-slate-50/60">
                  <td className="px-4 py-2.5 font-medium text-ink">{s.name}</td>
                  <td className="px-3 py-2.5 text-muted">{groupById.get(s.groupId)?.name ?? "—"}</td>
                  <td className="px-3 py-2.5 text-right">
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-danger"
                      title="Supprimer"
                      onClick={async () => {
                        if (!me) return;
                        try {
                          await deleteSubcategory(me, s);
                          toast("Sous-catégorie supprimée", "ok");
                        } catch {
                          toast("Action impossible", "error");
                        }
                      }}
                    >
                      <Icon name="trash" size={14} />
                    </Button>
                  </td>
                </tr>
              ))}
              {subcats.length === 0 && (
                <tr>
                  <td colSpan={3} className="px-4 py-10 text-center text-muted">
                    Aucune sous-catégorie.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={!!reasonTarget}
        onClose={() => setReasonTarget(null)}
        title="Masquer le contenu"
        footer={
          <>
            <Button variant="secondary" onClick={() => setReasonTarget(null)}>
              Annuler
            </Button>
            <Button variant="danger" onClick={doSoft}>
              Masquer
            </Button>
          </>
        }
      >
        <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} placeholder="Motif (optionnel)" maxLength={200} />
      </Modal>
    </div>
  );
}
