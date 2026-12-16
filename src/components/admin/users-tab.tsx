"use client";

import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/contexts/auth";
import {
  adminSetMembership,
  eraseUser,
  exportUserData,
  setUserStatus,
  subscribeAllMemberships,
  subscribeCategories,
  subscribeGroups,
  subscribeUsers,
} from "@/lib/store";
import { Avatar, Badge, Button, ConfirmDialog, Icon, Input, Modal, Select, Spinner, useToast } from "@/components/ui";
import { downloadFile, formatDate, timeAgo } from "@/lib/utils";
import type { AppUser, Category, Group, Membership } from "@/lib/types";

const STATUS_LABEL: Record<string, string> = {
  active: "Actif",
  pending: "En attente",
  suspended: "Suspendu",
  banned: "Banni",
};

export default function UsersTab() {
  const { profile: me } = useAuth();
  const toast = useToast();
  const [users, setUsers] = useState<AppUser[] | null>(null);
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [detail, setDetail] = useState<AppUser | null>(null);
  const [eraseTarget, setEraseTarget] = useState<AppUser | null>(null);
  const [eraseText, setEraseText] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => subscribeUsers(setUsers), []);
  useEffect(() => subscribeAllMemberships(setMemberships), []);
  useEffect(() => subscribeGroups(null, setGroups), []);
  useEffect(() => subscribeCategories(setCategories), []);

  const filtered = useMemo(() => {
    if (!users) return [];
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (statusFilter !== "all" && u.status !== statusFilter) return false;
      if (q && !`${u.name} ${u.email}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [users, search, statusFilter]);

  const groupById = useMemo(() => new Map(groups.map((g) => [g.id, g])), [groups]);
  const catById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  const membershipsOf = (uid: string) => memberships.filter((m) => m.userId === uid);
  const ownedOf = (uid: string) => {
    const cats = categories.filter((c) => c.ownerId === uid).map((c) => `Cat. ${c.name}`);
    const grps = groups.filter((g) => g.ownerId === uid).map((g) => `${g.categoryName} · ${g.name}`);
    return [...cats, ...grps];
  };

  const act = async (user: AppUser, status: AppUser["status"]) => {
    if (!me) return;
    try {
      await setUserStatus(user.uid, status, me);
      toast(`Statut mis à jour : ${STATUS_LABEL[status]}`, "ok");
    } catch {
      toast("Action impossible", "error");
    }
  };

  const doErase = async () => {
    if (!me || !eraseTarget) return;
    setBusy(true);
    try {
      await eraseUser(eraseTarget, me);
      toast("Compte supprimé (données personnelles effacées)", "ok");
      setEraseTarget(null);
    } catch {
      toast("Suppression impossible", "error");
    }
    setBusy(false);
  };

  if (!users) {
    return (
      <div className="flex justify-center py-16">
        <Spinner size={26} className="text-accent" />
      </div>
    );
  }

  const pendingCount = users.filter((u) => u.status === "pending").length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[220px]">
          <Icon name="search" size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Rechercher (nom, email)…" className="pl-9" />
        </div>
        <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="w-44" aria-label="Filtrer par statut">
          <option value="all">Tous les statuts</option>
          <option value="active">Actifs</option>
          <option value="pending">En attente</option>
          <option value="suspended">Suspendus</option>
          <option value="banned">Bannis</option>
        </Select>
        {pendingCount > 0 && <Badge tone="amber">{pendingCount} en attente</Badge>}
      </div>

      <div className="overflow-x-auto rounded-2xl border border-line bg-surface shadow-card">
        <table className="w-full min-w-[900px] text-[13px]">
          <thead>
            <tr className="border-b border-line bg-slate-50 text-left text-[12px] text-muted">
              <th className="px-4 py-2.5 font-medium">Utilisateur</th>
              <th className="px-3 py-2.5 font-medium">Adhésions</th>
              <th className="px-3 py-2.5 font-medium">Propriétaire de</th>
              <th className="px-3 py-2.5 font-medium">Rôle</th>
              <th className="px-3 py-2.5 font-medium">Statut</th>
              <th className="px-3 py-2.5 font-medium">Inscription</th>
              <th className="px-3 py-2.5 font-medium">Dernière activité</th>
              <th className="px-3 py-2.5 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((u) => (
              <tr key={u.uid} className="border-b border-line/60 last:border-0 hover:bg-slate-50/60">
                <td className="px-4 py-2.5">
                  <div className="flex items-center gap-2.5">
                    <Avatar id={u.uid} name={u.name} size={30} />
                    <div className="min-w-0">
                      <p className="truncate font-medium text-ink">{u.name}</p>
                      <p className="truncate text-[11px] text-muted">{u.email}</p>
                    </div>
                  </div>
                </td>
                <td className="px-3 py-2.5">
                  <div className="flex flex-wrap gap-1">
                    {membershipsOf(u.uid).slice(0, 3).map((m) => {
                      const g = groupById.get(m.groupId);
                      return (
                        <Badge key={m.id} tone="neutral">
                          {g ? `${catById.get(m.categoryId)?.name ?? ""} · ${g.name}`.trim() : m.groupId.slice(0, 8)}
                        </Badge>
                      );
                    })}
                    {membershipsOf(u.uid).length > 3 && <Badge tone="neutral">+{membershipsOf(u.uid).length - 3}</Badge>}
                    {membershipsOf(u.uid).length === 0 && <span className="text-muted">—</span>}
                  </div>
                </td>
                <td className="px-3 py-2.5 text-muted">{ownedOf(u.uid).join(", ") || "—"}</td>
                <td className="px-3 py-2.5">{u.role === "admin" ? <Badge tone="purple">Admin</Badge> : <span className="text-muted">Membre</span>}</td>
                <td className="px-3 py-2.5">
                  <Badge tone={u.status === "active" ? "green" : u.status === "pending" ? "amber" : u.status === "suspended" ? "amber" : "red"}>
                    {STATUS_LABEL[u.status]}
                  </Badge>
                </td>
                <td className="px-3 py-2.5 text-muted">{formatDate(u.createdAt)}</td>
                <td className="px-3 py-2.5 text-muted">{u.lastActiveAt ? timeAgo(u.lastActiveAt) : "—"}</td>
                <td className="px-3 py-2.5">
                  <div className="flex items-center justify-end gap-1">
                    {u.status === "pending" && (
                      <>
                        <Button size="sm" variant="soft" onClick={() => act(u, "active")} title="Approuver">
                          <Icon name="check" size={14} />
                        </Button>
                        <Button size="sm" variant="ghost" className="text-danger" onClick={() => act(u, "banned")} title="Refuser">
                          <Icon name="x" size={14} />
                        </Button>
                      </>
                    )}
                    {u.status === "active" && u.role !== "admin" && (
                      <>
                        <Button size="sm" variant="ghost" title="Suspendre" onClick={() => act(u, "suspended")}>
                          <Icon name="clock" size={14} />
                        </Button>
                        <Button size="sm" variant="ghost" className="text-danger" title="Bannir" onClick={() => act(u, "banned")}>
                          <Icon name="lock" size={14} />
                        </Button>
                      </>
                    )}
                    {(u.status === "suspended" || u.status === "banned") && (
                      <Button size="sm" variant="ghost" title="Réactiver" onClick={() => act(u, "active")}>
                        <Icon name="refresh" size={14} />
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" title="Gérer" onClick={() => setDetail(u)}>
                      <Icon name="settings" size={14} />
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-muted">
                  Aucun utilisateur trouvé.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Detail / memberships management */}
      <Modal open={!!detail} onClose={() => setDetail(null)} wide title={detail ? `Compte · ${detail.name}` : ""}>
        {detail && (
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={async () => {
                  const json = await exportUserData(detail.uid);
                  downloadFile(`rgpd-${detail.uid.slice(0, 8)}.json`, json, "application/json");
                }}
              >
                <Icon name="download" size={14} /> Export RGPD (JSON)
              </Button>
              <Button size="sm" variant="danger" onClick={() => setEraseTarget(detail)}>
                <Icon name="trash" size={14} /> Supprimer le compte
              </Button>
            </div>
            <div>
              <h3 className="mb-2 font-semibold text-ink">Adhésions ({membershipsOf(detail.uid).length})</h3>
              <ul className="space-y-1.5">
                {membershipsOf(detail.uid).map((m) => {
                  const g = groupById.get(m.groupId);
                  return (
                    <li key={m.id} className="flex items-center justify-between rounded-xl border border-line px-3 py-2">
                      <span>
                        {g ? `${catById.get(m.categoryId)?.name ?? ""} · ${g.name}`.trim() : m.groupId}
                        {m.role === "owner" && <Badge tone="purple" className="ml-2">Propriétaire</Badge>}
                      </span>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-danger"
                        aria-label="Retirer"
                        onClick={async () => {
                          if (!g || !me) return;
                          try {
                            await adminSetMembership(me, detail, g, false);
                            toast("Adhésion retirée", "ok");
                          } catch {
                            toast("Action impossible", "error");
                          }
                        }}
                      >
                        <Icon name="x" size={14} />
                      </Button>
                    </li>
                  );
                })}
                {membershipsOf(detail.uid).length === 0 && <li className="text-muted">Aucune adhésion.</li>}
              </ul>
            </div>
            <AddMembership detail={detail} me={me} groups={groups} categories={categories} onDone={() => toast("Adhésion ajoutée", "ok")} />
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={!!eraseTarget}
        onClose={() => setEraseTarget(null)}
        onConfirm={doErase}
        loading={busy}
        danger
        title="Supprimer définitivement le compte"
        message={
          <div className="space-y-2">
            <p>
              Le compte {eraseTarget?.name} ({eraseTarget?.email}) sera supprimé : profil, adhésions, fiches et clés IA.
              Ses leçons et messages seront anonymisés (« Utilisateur supprimé »).
            </p>
            <p className="text-[12px] text-muted">Action irréversible, conforme au RGPD (droit à l&apos;effacement).</p>
          </div>
        }
        confirmLabel="Supprimer le compte"
        requireText={eraseTarget?.email}
      />
    </div>
  );
}

function AddMembership({
  detail,
  me,
  groups,
  categories,
  onDone,
}: {
  detail: AppUser;
  me: AppUser | null;
  groups: Group[];
  categories: Category[];
  onDone: () => void;
}) {
  const toast = useToast();
  const [groupId, setGroupId] = useState("");
  const group = groups.find((g) => g.id === groupId);
  return (
    <div className="rounded-xl bg-slate-50 p-3">
      <h3 className="mb-2 font-semibold text-ink">Ajouter une adhésion</h3>
      <div className="flex gap-2">
        <Select value={groupId} onChange={(e) => setGroupId(e.target.value)} aria-label="Groupe">
          <option value="">Choisir un groupe…</option>
          {categories
            .filter((c) => !c.isArchived)
            .sort((a, b) => a.position - b.position)
            .map((c) => (
              <optgroup key={c.id} label={c.name}>
                {groups
                  .filter((g) => g.categoryId === c.id && !g.isArchived)
                  .map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
              </optgroup>
            ))}
        </Select>
        <Button
          disabled={!group || !me}
          onClick={async () => {
            if (!group || !me) return;
            try {
              await adminSetMembership(me, detail, group, true);
              setGroupId("");
              onDone();
            } catch {
              toast("Ajout impossible", "error");
            }
          }}
        >
          Ajouter
        </Button>
      </div>
    </div>
  );
}
