"use client";

import { useEffect, useMemo, useState } from "react";
import { subscribeAudit } from "@/lib/store";
import { Badge, Card, Input, Select } from "@/components/ui";
import { formatDateTime } from "@/lib/utils";
import type { AuditEntry } from "@/lib/types";

const ACTION_LABEL: Record<string, string> = {
  "category.create": "Catégorie créée",
  "category.rename": "Catégorie renommée",
  "category.update": "Catégorie modifiée",
  "category.reorder": "Catégorie réordonnée",
  "category.lock": "Catégorie verrouillée",
  "category.unlock": "Catégorie déverrouillée",
  "category.archive": "Catégorie archivée",
  "category.restore": "Catégorie restaurée",
  "category.merge": "Catégorie fusionnée",
  "category.delete": "Catégorie supprimée",
  "category.transfer": "Propriété transférée (catégorie)",
  "group.create": "Groupe créé",
  "group.rename": "Groupe renommé",
  "group.update": "Groupe modifié",
  "group.reorder": "Groupe réordonné",
  "group.lock": "Groupe verrouillé",
  "group.unlock": "Groupe déverrouillé",
  "group.archive": "Groupe archivé",
  "group.restore": "Groupe restauré",
  "group.merge": "Groupe fusionné",
  "group.delete": "Groupe supprimé",
  "group.transfer": "Propriété transférée (groupe)",
  "subcategory.create": "Sous-catégorie créée",
  "subcategory.delete": "Sous-catégorie supprimée",
  "lesson.pin": "Leçon épinglée",
  "lesson.unpin": "Leçon désépinglée",
  "lesson.hide": "Leçon masquée",
  "lesson.restore": "Leçon restaurée",
  "lesson.delete": "Leçon supprimée",
  "message.hide": "Message masqué",
  "message.restore": "Message restauré",
  "message.delete": "Message supprimé",
  "user.restore": "Compte réactivé",
  "user.pending": "Compte remis en attente",
  "user.suspended": "Compte suspendu",
  "user.banned": "Compte banni",
  "user.delete": "Compte supprimé (RGPD)",
  "user.bootstrap": "Administrateur fondateur",
  "membership.add": "Adhésion ajoutée",
  "membership.remove": "Adhésion retirée",
  "settings.update": "Paramètres modifiés",
};

function actionLabel(action: string): string {
  return ACTION_LABEL[action] ?? action;
}

export default function AuditTab() {
  const [entries, setEntries] = useState<AuditEntry[] | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");

  useEffect(() => subscribeAudit(setEntries), []);

  const filtered = useMemo(() => {
    if (!entries) return [];
    const q = search.trim().toLowerCase();
    return entries.filter((e) => {
      if (filter !== "all" && !e.action.startsWith(filter)) return false;
      if (q && !`${e.actorName} ${e.targetLabel} ${e.action}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [entries, search, filter]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Rechercher (acteur, cible)…" className="max-w-xs" />
        <Select value={filter} onChange={(e) => setFilter(e.target.value)} className="max-w-[220px]" aria-label="Filtrer par type d'action">
          <option value="all">Toutes les actions</option>
          <option value="category">Catégories</option>
          <option value="group">Groupes</option>
          <option value="lesson">Leçons</option>
          <option value="message">Messages</option>
          <option value="user">Utilisateurs</option>
          <option value="membership">Adhésions</option>
          <option value="settings">Paramètres</option>
        </Select>
      </div>

      <Card className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-[13px]">
          <thead>
            <tr className="border-b border-line bg-slate-50 text-left text-[12px] text-muted">
              <th className="px-4 py-2.5 font-medium">Date</th>
              <th className="px-3 py-2.5 font-medium">Acteur</th>
              <th className="px-3 py-2.5 font-medium">Action</th>
              <th className="px-3 py-2.5 font-medium">Cible</th>
              <th className="px-3 py-2.5 font-medium">Motif</th>
            </tr>
          </thead>
          <tbody>
            {(filtered ?? []).map((e) => (
              <tr key={e.id} className="border-b border-line/50 last:border-0 hover:bg-slate-50/60">
                <td className="whitespace-nowrap px-4 py-2.5 text-muted">{formatDateTime(e.createdAt)}</td>
                <td className="px-3 py-2.5 font-medium text-ink">{e.actorName}</td>
                <td className="px-3 py-2.5">
                  <Badge
                    tone={
                      e.action.includes("delete")
                        ? "red"
                        : e.action.includes("lock") || e.action.includes("hide") || e.action.includes("ban") || e.action.includes("suspend")
                          ? "amber"
                          : e.action.includes("create")
                            ? "green"
                            : "neutral"
                    }
                  >
                    {actionLabel(e.action)}
                  </Badge>
                </td>
                <td className="max-w-[240px] truncate px-3 py-2.5 text-ink">{e.targetLabel}</td>
                <td className="px-3 py-2.5 text-muted">{e.reason ?? "—"}</td>
              </tr>
            ))}
            {(filtered ?? []).length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-muted">
                  {entries ? "Aucune entrée." : "Chargement…"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
