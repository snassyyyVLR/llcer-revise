"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/contexts/auth";
import { joinGroup, leaveGroup, subscribeGroupMembers, subscribeUsers } from "@/lib/store";
import { timeAgo } from "@/lib/utils";
import { Badge, Button, ConfirmDialog, Icon, Modal, Select, useToast } from "@/components/ui";
import type { AppUser, Group, Membership } from "@/lib/types";

export function JoinLeaveButtons({ group, compact }: { group: Group; compact?: boolean }) {
  const { profile, isActive, isMemberOf } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const membership = isMemberOf(group.id);
  const isOwner = group.ownerId === profile?.uid;

  const join = async () => {
    if (!profile) return;
    setBusy(true);
    try {
      await joinGroup(profile, group);
      toast(`Vous avez rejoint « ${group.name} »`, "ok");
    } catch {
      toast("Impossible de rejoindre ce groupe", "error");
    }
    setBusy(false);
  };

  const leave = async () => {
    if (!profile) return;
    setBusy(true);
    try {
      await leaveGroup(profile, group, []);
      toast(`Vous avez quitté « ${group.name} »`, "ok");
    } catch {
      toast("Impossible de quitter ce groupe", "error");
    }
    setBusy(false);
    setConfirmLeave(false);
  };

  if (membership) {
    return (
      <>
        <Button
          variant="secondary"
          size={compact ? "sm" : "md"}
          disabled={busy}
          onClick={() => (isOwner ? setConfirmLeave(true) : leave())}
          title={isOwner ? "Vous êtes propriétaire" : undefined}
        >
          Rejoint
        </Button>
        <ConfirmDialog
          open={confirmLeave}
          onClose={() => setConfirmLeave(false)}
          onConfirm={leave}
          title="Quitter le groupe"
          message={
            <p>
              Vous êtes propriétaire de « {group.name} ». En quittant, la propriété sera transférée à
              l&apos;administrateur (utilisez « Transférer » sur la page du groupe pour choisir un membre).
            </p>
          }
          confirmLabel="Quitter le groupe"
          danger
        />
      </>
    );
  }

  if (group.isLocked || group.isArchived) {
    return group.isLocked ? (
      <Badge tone="amber">
        <Icon name="lock" size={11} /> Verrouillé
      </Badge>
    ) : (
      <Badge tone="neutral">Archivé</Badge>
    );
  }

  if (!isActive) return null;

  return (
    <Button size={compact ? "sm" : "md"} disabled={busy} onClick={join}>
      Rejoindre
    </Button>
  );
}

export function GroupCard({ group, categorySlug, unread, memberCount }: { group: Group; categorySlug: string; unread?: number; memberCount?: number }) {
  const { profile, isMemberOf } = useAuth();
  const joined = isMemberOf(group.id);
  const members = memberCount ?? group.memberCount;
  return (
    <div className="flex flex-col rounded-2xl border border-line bg-surface p-4 shadow-card transition-shadow hover:shadow-pop">
      <div className="mb-1 flex items-start justify-between gap-2">
        <Link href={`/categories/${categorySlug}/${group.slug}`} className="min-w-0 flex-1">
          <h3 className="truncate font-semibold text-ink hover:text-accent">{group.name}</h3>
        </Link>
        <div className="flex shrink-0 items-center gap-1.5">
          {typeof unread === "number" && unread > 0 && (
            <Badge tone="red" className="px-2">
              {unread > 99 ? "99+" : unread}
            </Badge>
          )}
          {joined && (
            <Badge tone="blue">
              <Icon name="check" size={11} /> Rejoint
            </Badge>
          )}
          {group.isLocked && (
            <Badge tone="amber">
              <Icon name="lock" size={11} />
            </Badge>
          )}
          {group.isArchived && <Badge tone="neutral">Archivé</Badge>}
        </div>
      </div>
      {group.description && <p className="mb-3 line-clamp-2 text-[13px] text-muted">{group.description}</p>}
      <div className="mt-auto flex items-center justify-between gap-2 pt-1">
        <div className="flex items-center gap-3 text-[12px] text-muted">
          <span className="inline-flex items-center gap-1">
            <Icon name="users" size={13} /> {members}
          </span>
          <span className="inline-flex items-center gap-1">
            <Icon name="clock" size={13} /> {group.lastActivityAt ? timeAgo(group.lastActivityAt) : "—"}
          </span>
          {group.ownerId === profile?.uid && <Badge tone="purple">Propriétaire</Badge>}
        </div>
        <JoinLeaveButtons group={group} compact />
      </div>
    </div>
  );
}

/** Owner leave dialog: choose a successor or hand over to the admin. */
export function LeaveGroupDialog({
  open,
  onClose,
  group,
  onLeft,
}: {
  open: boolean;
  onClose: () => void;
  group: Group;
  onLeft: () => void;
}) {
  const { profile } = useAuth();
  const toast = useToast();
  const [successor, setSuccessor] = useState("");
  const [members, setMembers] = useState<Membership[]>([]);
  const [users, setUsers] = useState<AppUser[]>([]);
  const [busy, setBusy] = useState(false);
  const isOwner = group.ownerId === profile?.uid;

  useEffect(() => {
    if (!open) return;
    const un1 = subscribeGroupMembers(group.id, setMembers);
    const un2 = subscribeUsers(setUsers);
    return () => {
      un1();
      un2();
    };
  }, [open, group.id]);

  const leave = async () => {
    if (!profile) return;
    setBusy(true);
    try {
      const admins = users.filter((u) => u.role === "admin");
      const succ = successor ? users.find((u) => u.uid === successor) : undefined;
      await leaveGroup(profile, group, admins, succ);
      toast(`Vous avez quitté « ${group.name} »`, "ok");
      onLeft();
      onClose();
    } catch {
      toast("Impossible de quitter ce groupe", "error");
    }
    setBusy(false);
  };

  const eligible = members.filter((m) => m.userId !== profile?.uid);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Quitter le groupe"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Annuler
          </Button>
          <Button variant="danger" onClick={leave} loading={busy}>
            Quitter
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm text-slate-700">
        <p>Quitter « {group.name} » ? Vos publications restent visibles.</p>
        {isOwner && (
          <div className="space-y-2 rounded-xl bg-accentsoft p-3">
            <p className="font-medium text-blue-900">Vous êtes propriétaire de ce groupe.</p>
            {eligible.length > 0 ? (
              <Select value={successor} onChange={(e) => setSuccessor(e.target.value)} aria-label="Nouveau propriétaire">
                <option value="">Transférer à l&apos;administrateur</option>
                {eligible.map((m) => {
                  const u = users.find((x) => x.uid === m.userId);
                  return (
                    <option key={m.userId} value={m.userId}>
                      {u?.name ?? "Utilisateur"}
                    </option>
                  );
                })}
              </Select>
            ) : (
              <p className="text-[13px] text-blue-900">La propriété reviendra automatiquement à l&apos;administrateur.</p>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
