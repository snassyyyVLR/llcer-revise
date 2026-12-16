"use client";

import { useEffect, useMemo, useState } from "react";
import { fetchRecentEvents, subscribeCategories, subscribeGroups, subscribeUsers } from "@/lib/store";
import { BarList, KpiCard, LineChart } from "@/components/charts";
import { Button, Card, Icon, Spinner, useToast } from "@/components/ui";
import { csvEscape, downloadFile } from "@/lib/utils";
import { useMemberCounts } from "@/lib/use-counts";
import type { AppUser, Category, Group, UsageEvent } from "@/lib/types";

const DAY = 86_400_000;
const COLORS = { blue: "#2563EB", green: "#059669", amber: "#D97706", violet: "#7C3AED" };

function dayKey(ts: number): string {
  return new Date(ts).toISOString().slice(0, 10);
}

export default function StatsTab() {
  const toast = useToast();
  const [events, setEvents] = useState<UsageEvent[] | null>(null);
  const [users, setUsers] = useState<AppUser[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);

  useEffect(() => {
    const since = Date.now() - 35 * DAY;
    fetchRecentEvents(since).then(setEvents).catch(() => setEvents([]));
  }, []);
  useEffect(() => subscribeUsers(setUsers), []);
  useEffect(() => subscribeGroups(null, setGroups), []);
  useEffect(() => subscribeCategories(setCategories), []);
  const memberCounts = useMemberCounts((groups ?? []).map((g) => g.id));

  const last30 = useMemo(() => {
    const out: string[] = [];
    for (let i = 29; i >= 0; i--) out.push(dayKey(Date.now() - i * DAY));
    return out;
  }, []);

  const stats = useMemo(() => {
    const evs = events ?? [];
    const now = Date.now();
    const distinctIn = (from: number) => new Set(evs.filter((e) => e.type === "session" && e.createdAt >= from).map((e) => e.userId)).size;
    const dauSeries = last30.map((d) => new Set(evs.filter((e) => e.type === "session" && dayKey(e.createdAt) === d).map((e) => e.userId)).size);
    const countByDay = (type: string) => last30.map((d) => evs.filter((e) => e.type === type && dayKey(e.createdAt) === d).length);
    const byCategory = new Map<string, number>();
    const byGroup = new Map<string, number>();
    for (const e of evs) {
      if (!["message_post", "lesson_create", "global_message_post", "ai_generate"].includes(e.type)) continue;
      if (e.categoryId) byCategory.set(e.categoryId, (byCategory.get(e.categoryId) ?? 0) + 1);
      if (e.groupId) byGroup.set(e.groupId, (byGroup.get(e.groupId) ?? 0) + 1);
    }
    return {
      dau: distinctIn(now - DAY),
      wau: distinctIn(now - 7 * DAY),
      mau: distinctIn(now - 30 * DAY),
      dauSeries,
      messagesSeries: countByDay("message_post"),
      lessonsSeries: countByDay("lesson_create"),
      aiSeries: countByDay("ai_generate"),
      joinsSeries: countByDay("join_group"),
      signupSeries: last30.map((d) => users.filter((u) => dayKey(u.createdAt) === d).length),
      byCategory: [...byCategory.entries()]
        .map(([id, v]) => ({ label: categories.find((c) => c.id === id)?.name ?? id.slice(0, 8), value: v }))
        .sort((a, b) => b.value - a.value)
        .slice(0, 8),
      byGroup: [...byGroup.entries()]
        .map(([id, v]) => ({ group: groups.find((g) => g.id === id), value: v }))
        .sort((a, b) => b.value - a.value)
        .slice(0, 10),
    };
  }, [events, users, groups, categories, last30]);

  const exportCsv = () => {
    const rows: string[] = [["date", "utilisateurs_actifs", "messages", "lecons", "fiches_ia", "adhesions", "inscriptions"].join(",")];
    last30.forEach((d, i) => {
      const row: Array<string | number> = [d, stats.dauSeries[i], stats.messagesSeries[i], stats.lessonsSeries[i], stats.aiSeries[i], stats.joinsSeries[i], stats.signupSeries[i]];
      rows.push(row.map((v) => csvEscape(v)).join(","));
    });
    downloadFile("statistiques-llcer.csv", rows.join("\n"), "text/csv;charset=utf-8");
    toast("Export CSV téléchargé", "ok");
  };

  if (!events) {
    return (
      <div className="flex justify-center py-16">
        <Spinner size={26} className="text-accent" />
      </div>
    );
  }

  const ownership = users
    .map((u) => ({
      label: u.name,
      value: categories.filter((c) => c.ownerId === u.uid).length + groups.filter((g) => g.ownerId === u.uid).length,
    }))
    .filter((x) => x.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, 8);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <KpiCard label="Utilisateurs (jour)" value={stats.dau} hint="DAU" />
        <KpiCard label="Utilisateurs (7 j)" value={stats.wau} hint="WAU" />
        <KpiCard label="Utilisateurs (30 j)" value={stats.mau} hint="MAU" />
        <KpiCard label="Inscrits" value={users.length} hint={`${stats.signupSeries.slice(-7).reduce((a, b) => a + b, 0)} cette semaine`} />
        <KpiCard label="Groupes" value={groups.length} hint={`${categories.length} catégories`} />
        <KpiCard label="Fiches IA (30 j)" value={stats.aiSeries.reduce((a, b) => a + b, 0)} />
      </div>

      <Card className="p-4">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="font-semibold text-ink">Activité quotidienne (30 jours)</h3>
          <Button size="sm" variant="secondary" onClick={exportCsv}>
            <Icon name="download" size={14} /> Export CSV
          </Button>
        </div>
        <LineChart
          labels={last30.map((d) => d.slice(5))}
          series={[
            { name: "Utilisateurs actifs", values: stats.dauSeries, color: COLORS.blue },
            { name: "Messages", values: stats.messagesSeries, color: COLORS.green },
            { name: "Leçons", values: stats.lessonsSeries, color: COLORS.amber },
          ]}
        />
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <h3 className="mb-3 font-semibold text-ink">Activité par catégorie (30 jours)</h3>
          <BarList data={stats.byCategory} />
        </Card>
        <Card className="p-4">
          <h3 className="mb-3 font-semibold text-ink">Nouveaux membres & adhésions (30 jours)</h3>
          <LineChart
            height={170}
            labels={last30.map((d) => d.slice(5))}
            series={[
              { name: "Inscriptions", values: stats.signupSeries, color: COLORS.violet },
              { name: "Adhésions à un groupe", values: stats.joinsSeries, color: COLORS.green },
            ]}
          />
        </Card>
      </div>

      <Card className="overflow-x-auto p-4">
        <h3 className="mb-3 font-semibold text-ink">Top groupes (30 jours)</h3>
        <table className="w-full min-w-[420px] text-[13px]">
          <thead>
            <tr className="border-b border-line text-left text-[12px] text-muted">
              <th className="py-2 font-medium">Groupe</th>
              <th className="py-2 font-medium">Catégorie</th>
              <th className="py-2 font-medium">Membres</th>
              <th className="py-2 font-medium text-right">Actions (30 j)</th>
            </tr>
          </thead>
          <tbody>
            {stats.byGroup.map(({ group, value }) => (
              <tr key={group?.id ?? Math.random()} className="border-b border-line/50 last:border-0">
                <td className="py-2 font-medium text-ink">{group?.name ?? "—"}</td>
                <td className="py-2 text-muted">{group?.categoryName ?? "—"}</td>
                <td className="py-2 text-muted">{group ? memberCounts[group.id] ?? group.memberCount : 0}</td>
                <td className="py-2 text-right font-medium">{value}</td>
              </tr>
            ))}
            {stats.byGroup.length === 0 && (
              <tr>
                <td colSpan={4} className="py-6 text-center text-muted">
                  Aucune activité enregistrée.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>

      <Card className="p-4">
        <h3 className="mb-3 font-semibold text-ink">Répartition de la propriété</h3>
        <BarList data={ownership} color={COLORS.violet} />
      </Card>

      <p className="text-[11px] text-muted">
        Suivi first-party uniquement : événements agrégés en base, aucun traceur tiers. Événements bruts conservés 12 mois.
      </p>
    </div>
  );
}
