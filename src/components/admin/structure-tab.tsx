"use client";

import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/contexts/auth";
import {
  deleteCategory,
  deleteGroup,
  mergeCategory,
  mergeGroup,
  reorderCategories,
  reorderGroups,
  subscribeCategories,
  subscribeGroups,
  subscribeUsers,
  transferCategoryOwnership,
  transferGroupOwnership,
  updateCategory,
  updateGroup,
} from "@/lib/store";
import { Badge, Button, Icon, Input, Modal, Select, Spinner, Textarea, useToast } from "@/components/ui";
import { useMemberCounts } from "@/lib/use-counts";
import type { AppUser, Category, Group } from "@/lib/types";

type Action =
  | { type: "renameCat"; cat: Category }
  | { type: "renameGroup"; group: Group }
  | { type: "transferCat"; cat: Category }
  | { type: "transferGroup"; group: Group }
  | { type: "mergeCat"; cat: Category }
  | { type: "mergeGroup"; group: Group }
  | { type: "deleteCat"; cat: Category }
  | { type: "deleteGroup"; group: Group }
  | null;

export default function StructureTab() {
  const { profile: me } = useAuth();
  const toast = useToast();
  const [categories, setCategories] = useState<Category[] | null>(null);
  const [groups, setGroups] = useState<Group[]>([]);
  const [users, setUsers] = useState<AppUser[]>([]);
  const [action, setAction] = useState<Action>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [targetId, setTargetId] = useState("");
  const [moveTarget, setMoveTarget] = useState("");
  const [groupDecisions, setGroupDecisions] = useState<Record<string, "move" | "archive">>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => subscribeCategories(setCategories), []);
  useEffect(() => subscribeGroups(null, setGroups), []);
  useEffect(() => subscribeUsers(setUsers), []);

  // Live member counts — the denormalized memberCount is not maintained on self-service joins/leaves.
  const memberCounts = useMemberCounts(groups.map((g) => g.id));

  const groupsOf = (categoryId: string) => groups.filter((g) => g.categoryId === categoryId).sort((a, b) => a.position - b.position);
  const otherCats = (cat: Category) => (categories ?? []).filter((c) => c.id !== cat.id);
  const otherGroups = (group: Group) => groups.filter((g) => g.id !== group.id && !g.isArchived);

  const guard = () => {
    if (!me) {
      toast("Non autorisé", "error");
      return false;
    }
    return true;
  };

  const open = (a: NonNullable<Action>) => {
    if (a.type === "renameCat") {
      setName(a.cat.name);
      setDescription(a.cat.description);
    } else if (a.type === "renameGroup") {
      setName(a.group.name);
      setDescription(a.group.description);
    }
    setTargetId("");
    setAction(a);
  };

  const confirm = async () => {
    if (!me || !action) return;
    setBusy(true);
    try {
      switch (action.type) {
        case "renameCat":
          await updateCategory(me, action.cat.id, { name: name.trim(), description: description.trim() }, "category.rename");
          break;
        case "renameGroup":
          await updateGroup(me, action.group.id, { name: name.trim(), description: description.trim() }, "group.rename");
          break;
        case "transferCat": {
          const u = users.find((x) => x.uid === targetId);
          if (u) await transferCategoryOwnership(me, action.cat, u);
          break;
        }
        case "transferGroup": {
          const u = users.find((x) => x.uid === targetId);
          if (u) await transferGroupOwnership(me, action.group, u);
          break;
        }
        case "mergeCat": {
          const t = otherCats(action.cat).find((c) => c.id === targetId);
          if (t) await mergeCategory(me, action.cat, t);
          break;
        }
        case "mergeGroup": {
          const t = otherGroups(action.group).find((g) => g.id === targetId);
          if (t) await mergeGroup(me, action.group, t);
          break;
        }
        case "deleteCat": {
          const target = otherCats(action.cat).find((c) => c.id === moveTarget);
          const gs = groupsOf(action.cat.id);
          await deleteCategory(me, action.cat, gs.map((g) => ({ group: g, mode: groupDecisions[g.id] ?? "move", target })));
          break;
        }
        case "deleteGroup":
          await deleteGroup(me, action.group);
          break;
      }
      toast("Action effectuée", "ok");
      setAction(null);
    } catch {
      toast("Action impossible", "error");
    }
    setBusy(false);
  };

  const runInline = async (fn: () => Promise<void>) => {
    if (!guard()) return;
    try {
      await fn();
    } catch {
      toast("Action impossible", "error");
    }
  };

  if (!categories) {
    return (
      <div className="flex justify-center py-16">
        <Spinner size={26} className="text-accent" />
      </div>
    );
  }

  const sorted = [...categories].sort((a, b) => a.position - b.position);

  return (
    <div className="space-y-4">
      {sorted.map((c) => (
        <div key={c.id} className="rounded-2xl border border-line bg-surface shadow-card">
          <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
            <span className="font-semibold text-ink">{c.name}</span>
            {c.isLocked && (
              <Badge tone="amber">
                <Icon name="lock" size={11} />
              </Badge>
            )}
            {c.isArchived && <Badge tone="neutral">Archivée</Badge>}
            <span className="text-[12px] text-muted">· {c.ownerName}</span>
            <div className="ml-auto flex items-center gap-1">
              <IconBtn icon="up" label="Monter" onClick={() => runInline(() => reorderCategories(me!, categories, c.id, "up"))} />
              <IconBtn icon="down" label="Descendre" onClick={() => runInline(() => reorderCategories(me!, categories, c.id, "down"))} />
              <IconBtn icon="edit" label="Renommer" onClick={() => open({ type: "renameCat", cat: c })} />
              <IconBtn icon="swap" label="Transférer" onClick={() => open({ type: "transferCat", cat: c })} />
              <IconBtn icon="archive" label={c.isArchived ? "Restaurer" : "Archiver"} onClick={() => runInline(() => updateCategory(me!, c.id, { isArchived: !c.isArchived }, c.isArchived ? "category.restore" : "category.archive"))} />
              <IconBtn icon="lock" label={c.isLocked ? "Déverrouiller" : "Verrouiller"} onClick={() => runInline(() => updateCategory(me!, c.id, { isLocked: !c.isLocked }, c.isLocked ? "category.unlock" : "category.lock"))} />
              {otherCats(c).length > 0 && <IconBtn icon="merge" label="Fusionner" onClick={() => open({ type: "mergeCat", cat: c })} />}
              <IconBtn icon="trash" label="Supprimer" danger onClick={() => open({ type: "deleteCat", cat: c })} />
            </div>
          </div>
          <ul className="divide-y divide-line/60">
            {groupsOf(c.id).map((g) => (
              <li key={g.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5 text-sm">
                <span className="font-medium text-ink">{g.name}</span>
                {g.isLocked && (
                  <Badge tone="amber">
                    <Icon name="lock" size={11} />
                  </Badge>
                )}
                {g.isArchived && <Badge tone="neutral">Archivé</Badge>}
                <span className="text-[12px] text-muted">· {memberCounts[g.id] ?? 0} membres · {g.ownerName}</span>
                <div className="ml-auto flex items-center gap-1">
                  <IconBtn icon="up" label="Monter" onClick={() => runInline(() => reorderGroups(me!, groupsOf(c.id), g.id, "up"))} />
                  <IconBtn icon="down" label="Descendre" onClick={() => runInline(() => reorderGroups(me!, groupsOf(c.id), g.id, "down"))} />
                  <IconBtn icon="edit" label="Renommer" onClick={() => open({ type: "renameGroup", group: g })} />
                  <IconBtn icon="swap" label="Transférer" onClick={() => open({ type: "transferGroup", group: g })} />
                  <IconBtn icon="archive" label={g.isArchived ? "Restaurer" : "Archiver"} onClick={() => runInline(() => updateGroup(me!, g.id, { isArchived: !g.isArchived }, g.isArchived ? "group.restore" : "group.archive"))} />
                  <IconBtn icon="lock" label={g.isLocked ? "Déverrouiller" : "Verrouiller"} onClick={() => runInline(() => updateGroup(me!, g.id, { isLocked: !g.isLocked }, g.isLocked ? "group.unlock" : "group.lock"))} />
                  {otherGroups(g).length > 0 && <IconBtn icon="merge" label="Fusionner" onClick={() => open({ type: "mergeGroup", group: g })} />}
                  <IconBtn icon="trash" label="Supprimer" danger onClick={() => open({ type: "deleteGroup", group: g })} />
                </div>
              </li>
            ))}
            {groupsOf(c.id).length === 0 && <li className="px-4 py-3 text-[13px] text-muted">Aucun groupe.</li>}
          </ul>
        </div>
      ))}
      {sorted.length === 0 && <p className="py-10 text-center text-sm text-muted">Aucune catégorie.</p>}

      {/* Rename */}
      <Modal
        open={action?.type === "renameCat" || action?.type === "renameGroup"}
        onClose={() => setAction(null)}
        title={action?.type === "renameCat" ? "Modifier la catégorie" : "Modifier le groupe"}
        footer={
          <>
            <Button variant="secondary" onClick={() => setAction(null)}>
              Annuler
            </Button>
            <Button onClick={confirm} loading={busy} disabled={!name.trim()}>
              Enregistrer
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} aria-label="Nom" />
          <Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} maxLength={300} placeholder="Description" aria-label="Description" />
        </div>
      </Modal>

      {/* Transfer */}
      <Modal
        open={action?.type === "transferCat" || action?.type === "transferGroup"}
        onClose={() => setAction(null)}
        title="Transférer la propriété"
        footer={
          <>
            <Button variant="secondary" onClick={() => setAction(null)}>
              Annuler
            </Button>
            <Button onClick={confirm} loading={busy} disabled={!targetId}>
              Transférer
            </Button>
          </>
        }
      >
        <Select value={targetId} onChange={(e) => setTargetId(e.target.value)} aria-label="Nouveau propriétaire">
          <option value="">Sélectionner un utilisateur…</option>
          {users
            .filter((u) => u.status !== "banned" && u.uid !== (action?.type === "transferCat" ? action.cat.ownerId : action?.type === "transferGroup" ? action.group.ownerId : ""))
            .map((u) => (
              <option key={u.uid} value={u.uid}>
                {u.name} ({u.email})
              </option>
            ))}
        </Select>
      </Modal>

      {/* Merge */}
      <Modal
        open={action?.type === "mergeCat" || action?.type === "mergeGroup"}
        onClose={() => setAction(null)}
        title="Fusionner"
        footer={
          <>
            <Button variant="secondary" onClick={() => setAction(null)}>
              Annuler
            </Button>
            <Button onClick={confirm} loading={busy} disabled={!targetId}>
              Fusionner
            </Button>
          </>
        }
      >
        {action?.type === "mergeCat" ? (
          <>
            <p className="mb-3 text-sm text-slate-700">
              Les groupes de « {action.cat.name} » seront déplacés vers la cible, qui disparaîtra ensuite.
            </p>
            <Select value={targetId} onChange={(e) => setTargetId(e.target.value)} aria-label="Cible">
              <option value="">Catégorie cible…</option>
              {otherCats(action.cat).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </>
        ) : action?.type === "mergeGroup" ? (
          <>
            <p className="mb-3 text-sm text-slate-700">
              Les leçons, messages et membres de « {action.group.name} » seront déplacés vers la cible, qui disparaîtra
              ensuite.
            </p>
            <Select value={targetId} onChange={(e) => setTargetId(e.target.value)} aria-label="Cible">
              <option value="">Groupe cible…</option>
              {otherGroups(action.group).map((g) => (
                <option key={g.id} value={g.id}>
                  {g.categoryName} · {g.name}
                </option>
              ))}
            </Select>
          </>
        ) : null}
      </Modal>

      {/* Delete category */}
      <Modal
        open={action?.type === "deleteCat"}
        onClose={() => setAction(null)}
        title="Supprimer la catégorie"
        footer={
          <>
            <Button variant="secondary" onClick={() => setAction(null)}>
              Annuler
            </Button>
            <Button variant="danger" onClick={confirm} loading={busy}>
              Supprimer
            </Button>
          </>
        }
      >
        <p className="mb-3 text-sm text-slate-700">Choisissez le sort de chaque groupe — aucun travail étudiant n&apos;est détruit :</p>
        {action?.type === "deleteCat" && groupsOf(action.cat.id).length > 0 && (
          <div className="mb-3">
            <Select value={moveTarget} onChange={(e) => setMoveTarget(e.target.value)} aria-label="Destination">
              <option value="">Déplacer les groupes vers…</option>
              {otherCats(action.cat).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </div>
        )}
        <div className="space-y-2">
          {action?.type === "deleteCat" &&
            groupsOf(action.cat.id).map((g) => (
              <div key={g.id} className="flex items-center gap-2 rounded-xl border border-line p-2.5">
                <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink">{g.name}</span>
                <Select
                  className="w-44"
                  value={groupDecisions[g.id] ?? "move"}
                  onChange={(e) => setGroupDecisions((d) => ({ ...d, [g.id]: e.target.value as "move" | "archive" }))}
                >
                  <option value="move">Déplacer</option>
                  <option value="archive">Archiver</option>
                </Select>
              </div>
            ))}
        </div>
      </Modal>

      {/* Delete group */}
      <Modal
        open={action?.type === "deleteGroup"}
        onClose={() => setAction(null)}
        title="Supprimer le groupe"
        footer={
          <>
            <Button variant="secondary" onClick={() => setAction(null)}>
              Annuler
            </Button>
            <Button variant="danger" onClick={confirm} loading={busy}>
              Supprimer
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-700">
          Les leçons et messages seront archivés (masqués, restaurables), les adhésions supprimées. Action consignée au
          journal d&apos;audit.
        </p>
      </Modal>
    </div>
  );
}

function IconBtn({ icon, label, onClick, danger }: { icon: string; label: string; onClick: () => void; danger?: boolean }) {
  return (
    <Button size="icon" variant="ghost" className={danger ? "text-danger" : ""} title={label} aria-label={label} onClick={onClick}>
      <Icon name={icon === "merge" ? "swap" : icon} size={15} />
    </Button>
  );
}
