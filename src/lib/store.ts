"use client";

import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  Bytes,
  DocumentData,
  DocumentReference,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  QuerySnapshot,
  startAfter,
} from "firebase/firestore";
import { db } from "./firebase";
import {
  ATTACHMENT_ALLOWED_EXT,
  ATTACHMENT_CHUNKS_PER_BATCH,
  ATTACHMENT_CHUNK_BYTES,
  ATTACHMENT_MAX_BYTES,
  ATTACHMENT_MIME,
  DEFAULT_SETTINGS,
  attachmentExt,
} from "./constants";
import { formatFileSize, uniqueSlug, slugify } from "./utils";
import type {
  Announcement,
  AnnouncementLevel,
  AppUser,
  AttachmentMeta,
  AuditEntry,
  Category,
  ChatMessage,
  Group,
  Lesson,
  Membership,
  PublicSettings,
  RevisionSheet,
  Subcategory,
  UsageEvent,
} from "./types";

const USERS = "users";
const SETTINGS = "settings";
const ANNOUNCEMENTS = "announcements";
const CATEGORIES = "categories";
const GROUPS = "groups";
const MEMBERSHIPS = "memberships";
const SUBCATEGORIES = "subcategories";
const LESSONS = "lessons";
const GROUP_MESSAGES = "groupMessages";
const GLOBAL_MESSAGES = "globalMessages";
const SHEETS = "revisionSheets";
const CREDENTIALS = "apiCredentials";
const AUDIT = "auditLog";
const EVENTS = "usageEvents";

export function membershipId(uid: string, groupId: string) {
  return `${uid}_${groupId}`;
}

function snapList<T>(qs: QuerySnapshot<DocumentData>): T[] {
  return qs.docs.map((d) => ({ id: d.id, ...d.data() }) as T);
}

interface BatchOp {
  type: "set" | "update" | "delete";
  ref: DocumentReference<DocumentData>;
  data?: DocumentData;
}

async function commitBatch(ops: BatchOp[]): Promise<void> {
  const MAX = 450;
  for (let i = 0; i < ops.length; i += MAX) {
    const b = writeBatch(db);
    for (const op of ops.slice(i, i + MAX)) {
      if (op.type === "set") b.set(op.ref, op.data!);
      else if (op.type === "update") b.update(op.ref, op.data!);
      else b.delete(op.ref);
    }
    await b.commit();
  }
}

// ================= Settings =================

export async function ensureSettings(): Promise<PublicSettings> {
  const ref = doc(db, SETTINGS, "public");
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) return { ...DEFAULT_SETTINGS, ...(snap.data() as PublicSettings) };
    await setDoc(ref, DEFAULT_SETTINGS);
    return DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export async function saveSettings(actor: AppUser, patch: Partial<PublicSettings>): Promise<void> {
  await updateDoc(doc(db, SETTINGS, "public"), { ...patch });
  await audit(actor, "settings.update", "settings", "public", "Paramètres du site");
}

// Admin bootstrap: the first user to claim the bootstrap doc becomes admin (race-safe).
let adminClaimAttempted = false;
export async function claimAdmin(user: AppUser): Promise<boolean> {
  if (adminClaimAttempted || user.role === "admin") return false;
  adminClaimAttempted = true;
  const ref = doc(db, SETTINGS, "bootstrap");
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) return false;
    const b = writeBatch(db);
    b.set(ref, { adminUid: user.uid, claimedAt: Date.now() });
    b.update(doc(db, USERS, user.uid), { role: "admin" });
    await b.commit();
    await audit(user, "user.bootstrap", "user", user.uid, `${user.name} (administrateur fondateur)`);
    return true;
  } catch {
    return false;
  }
}

/** UID du fondateur enregistré dans settings/bootstrap (null si absent ou illisible). */
export async function getBootstrapAdminUid(): Promise<string | null> {
  try {
    const snap = await getDoc(doc(db, SETTINGS, "bootstrap"));
    return snap.exists() ? ((snap.data().adminUid as string | undefined) ?? null) : null;
  } catch {
    return null;
  }
}

/**
 * Auto-réparation : rétablit le rôle admin du fondateur si son document utilisateur a été
 * recréé sans le rôle (règle dédiée : isSelf + bootstrap.adminUid == moi, champ role → admin).
 */
export async function restoreFounderAdmin(uid: string, actor: AppUser): Promise<void> {
  await updateDoc(doc(db, USERS, uid), { role: "admin" });
  await audit(actor, "user.adminRestore", "user", uid, "Statut admin restauré depuis le bootstrap");
}

// ================= Annonces (bandeau du site, gérées depuis le panel admin) =================

/** Abonnement live à toutes les annonces (actives et passées) — lecture réservée aux connectés. */
export function subscribeAnnouncements(cb: (anns: Announcement[]) => void, onError?: (e: unknown) => void): () => void {
  return onSnapshot(
    query(collection(db, ANNOUNCEMENTS), orderBy("createdAt", "desc"), limit(100)),
    (qs) => cb(snapList<Announcement>(qs)),
    onError
  );
}

export async function createAnnouncement(
  actor: AppUser,
  data: { title: string; body: string; level: AnnouncementLevel; expiresAt: number | null }
): Promise<void> {
  const ref = await addDoc(collection(db, ANNOUNCEMENTS), {
    title: data.title,
    body: data.body,
    level: data.level,
    active: true,
    createdBy: actor.uid,
    createdByName: actor.name,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    expiresAt: data.expiresAt,
  });
  await audit(actor, "announcement.create", "announcement", ref.id, data.title);
}

export async function updateAnnouncement(
  actor: AppUser,
  ann: Announcement,
  patch: { title?: string; body?: string; level?: AnnouncementLevel; expiresAt?: number | null }
): Promise<void> {
  await updateDoc(doc(db, ANNOUNCEMENTS, ann.id), { ...patch, updatedAt: Date.now() });
  await audit(actor, "announcement.update", "announcement", ann.id, ann.title);
}

export async function setAnnouncementActive(actor: AppUser, ann: Announcement, active: boolean): Promise<void> {
  await updateDoc(doc(db, ANNOUNCEMENTS, ann.id), { active, updatedAt: Date.now() });
  await audit(actor, active ? "announcement.activate" : "announcement.deactivate", "announcement", ann.id, ann.title);
}

export async function deleteAnnouncement(actor: AppUser, ann: Announcement): Promise<void> {
  await deleteDoc(doc(db, ANNOUNCEMENTS, ann.id));
  await audit(actor, "announcement.delete", "announcement", ann.id, ann.title);
}

// ================= Users =================

export function subscribeUsers(cb: (users: AppUser[]) => void, onError?: (e: unknown) => void): () => void {
  return onSnapshot(
    query(collection(db, USERS), orderBy("createdAt", "asc"), limit(1000)),
    (qs) => cb(snapList<AppUser>(qs)),
    onError
  );
}

export async function getUserDoc(uid: string): Promise<AppUser | null> {
  const snap = await getDoc(doc(db, USERS, uid));
  return snap.exists() ? ({ uid: snap.id, ...snap.data() } as AppUser) : null;
}

export async function updateUserName(uid: string, name: string): Promise<void> {
  await updateDoc(doc(db, USERS, uid), { name });
}

export async function updateLastActive(uid: string): Promise<void> {
  await updateDoc(doc(db, USERS, uid), { lastActiveAt: Date.now() });
}

export async function setUserStatus(uid: string, status: AppUser["status"], actor: AppUser): Promise<void> {
  await updateDoc(doc(db, USERS, uid), { status });
  const action = status === "active" ? "user.restore" : status === "pending" ? "user.pending" : `user.${status}`;
  await audit(actor, action, "user", uid, `Utilisateur ${uid}`);
}

export async function setAsAdmin(uid: string, actor: AppUser): Promise<void> {
  await updateDoc(doc(db, USERS, uid), { role: "admin" });
  await audit(actor, "user.promote", "user", uid, `Utilisateur ${uid}`);
}

export async function markRead(uid: string, key: string): Promise<void> {
  await setDoc(doc(db, USERS, uid), { readState: { [key]: Date.now() } }, { merge: true });
}

export async function eraseUser(target: AppUser, actor: AppUser): Promise<void> {
  const ops: BatchOp[] = [];
  const lessons = await getDocs(query(collection(db, LESSONS), where("authorId", "==", target.uid)));
  lessons.forEach((d) => ops.push({ type: "update", ref: d.ref, data: { authorName: "Utilisateur supprimé" } }));
  // Anonymise les pièces jointes encore référencées (métadonnées uniquement).
  try {
    for (const d of lessons.docs) {
      const atts = await getDocs(query(collection(d.ref, "attachments"), where("uploadedBy", "==", target.uid), limit(50)));
      atts.forEach((a) => ops.push({ type: "update", ref: a.ref, data: { uploaderName: "Utilisateur supprimé" } }));
    }
  } catch {
    // best effort
  }
  const gmsgs = await getDocs(query(collection(db, GROUP_MESSAGES), where("authorId", "==", target.uid)));
  gmsgs.forEach((d) => ops.push({ type: "update", ref: d.ref, data: { authorName: "Utilisateur supprimé" } }));
  const msgs = await getDocs(query(collection(db, GLOBAL_MESSAGES), where("authorId", "==", target.uid)));
  msgs.forEach((d) => ops.push({ type: "update", ref: d.ref, data: { authorName: "Utilisateur supprimé" } }));
  const memberships = await getDocs(query(collection(db, MEMBERSHIPS), where("userId", "==", target.uid)));
  memberships.forEach((d) => ops.push({ type: "delete", ref: d.ref }));
  const sheets = await getDocs(query(collection(db, SHEETS), where("userId", "==", target.uid)));
  sheets.forEach((d) => ops.push({ type: "delete", ref: d.ref }));
  const events = await getDocs(query(collection(db, EVENTS), where("userId", "==", target.uid)));
  events.forEach((d) => ops.push({ type: "delete", ref: d.ref }));
  ops.push({ type: "delete", ref: doc(db, CREDENTIALS, target.uid) });
  ops.push({ type: "delete", ref: doc(db, USERS, target.uid) });
  await commitBatch(ops);
  await audit(actor, "user.delete", "user", target.uid, target.email, "Compte supprimé (RGPD)");
}

export async function exportUserData(uid: string): Promise<string> {
  const payload: Record<string, unknown> = {};
  payload.utilisateur = (await getUserDoc(uid)) ?? null;
  const memberships = await getDocs(query(collection(db, MEMBERSHIPS), where("userId", "==", uid)));
  payload.adhesions = memberships.docs.map((d) => d.data());
  const lessons = await getDocs(query(collection(db, LESSONS), where("authorId", "==", uid)));
  payload.lecons = lessons.docs.map((d) => ({ id: d.id, ...d.data() }));
  const gmsgs = await getDocs(query(collection(db, GROUP_MESSAGES), where("authorId", "==", uid)));
  payload.messagesGroupe = gmsgs.docs.map((d) => ({ id: d.id, ...d.data() }));
  const msgs = await getDocs(query(collection(db, GLOBAL_MESSAGES), where("authorId", "==", uid)));
  payload.messagesGlobaux = msgs.docs.map((d) => ({ id: d.id, ...d.data() }));
  const sheets = await getDocs(query(collection(db, SHEETS), where("userId", "==", uid)));
  payload.fiches = sheets.docs.map((d) => ({ id: d.id, ...d.data() }));
  // Métadonnées des pièces jointes de chaque leçon (le contenu binaire n'est pas exporté).
  try {
    const pj: Record<string, unknown>[] = [];
    for (const d of lessons.docs) {
      const atts = await getDocs(query(collection(d.ref, "attachments"), limit(50)));
      atts.forEach((a) => pj.push({ lecon: d.id, id: a.id, ...a.data() }));
    }
    payload.piecesJointes = pj;
  } catch {
    payload.piecesJointes = [];
  }
  return JSON.stringify(payload, null, 2);
}

// ================= Audit & usage events =================

export async function audit(
  actor: { uid: string; name: string },
  action: string,
  targetType: string,
  targetId: string,
  targetLabel: string,
  reason?: string
): Promise<void> {
  await addDoc(collection(db, AUDIT), {
    actorId: actor.uid,
    actorName: actor.name,
    action,
    targetType,
    targetId,
    targetLabel,
    ...(reason ? { reason } : {}),
    createdAt: Date.now(),
  });
}

export function subscribeAudit(cb: (entries: AuditEntry[]) => void): () => void {
  return onSnapshot(query(collection(db, AUDIT), orderBy("createdAt", "desc"), limit(300)), (qs) => cb(snapList<AuditEntry>(qs)));
}

export async function track(userId: string, type: string, extra?: { groupId?: string; categoryId?: string }): Promise<void> {
  try {
    await addDoc(collection(db, EVENTS), {
      userId,
      type,
      createdAt: Date.now(),
      ...(extra?.groupId ? { groupId: extra.groupId } : {}),
      ...(extra?.categoryId ? { categoryId: extra.categoryId } : {}),
    });
  } catch {
    // analytics must never break the UX
  }
}

export async function fetchRecentEvents(sinceMs: number): Promise<UsageEvent[]> {
  const out: UsageEvent[] = [];
  let cursor: DocumentData | undefined;
  for (let page = 0; page < 8; page++) {
    const q = cursor
      ? query(collection(db, EVENTS), orderBy("createdAt", "desc"), startAfter(cursor), limit(800))
      : query(collection(db, EVENTS), orderBy("createdAt", "desc"), limit(800));
    const qs = await getDocs(q);
    if (qs.empty) break;
    const batch = snapList<UsageEvent>(qs);
    out.push(...batch);
    const oldest = batch[batch.length - 1];
    cursor = qs.docs[qs.docs.length - 1];
    if (batch.length < 800 || oldest.createdAt < sinceMs) break;
  }
  return out.filter((e) => e.createdAt >= sinceMs);
}

// ================= Categories =================

export function subscribeCategories(cb: (cats: Category[]) => void, onError?: (e: unknown) => void): () => void {
  return onSnapshot(query(collection(db, CATEGORIES), orderBy("position", "asc"), limit(300)), (qs) => cb(snapList<Category>(qs)), onError);
}

export async function createCategory(user: AppUser, name: string, description: string, existing: Category[]): Promise<Category> {
  const slug = uniqueSlug(slugify(name), new Set(existing.map((c) => c.slug)));
  const position = existing.length ? Math.max(...existing.map((c) => c.position)) + 1 : 0;
  const ref = doc(collection(db, CATEGORIES));
  const data: Omit<Category, "id"> = {
    name,
    slug,
    description,
    ownerId: user.uid,
    ownerName: user.name,
    position,
    isLocked: false,
    isArchived: false,
    groupCount: 0,
    lastActivityAt: Date.now(),
    createdAt: Date.now(),
  };
  await setDoc(ref, data);
  await audit(user, "category.create", "category", ref.id, name);
  return { id: ref.id, ...data };
}

export async function updateCategory(actor: AppUser, id: string, patch: Partial<Category>, action = "category.update"): Promise<void> {
  await updateDoc(doc(db, CATEGORIES, id), patch);
  await audit(actor, action, "category", id, patch.name ?? id);
}

export async function reorderCategories(actor: AppUser, cats: Category[], id: string, dir: "up" | "down"): Promise<void> {
  const sorted = [...cats].sort((a, b) => a.position - b.position);
  const idx = sorted.findIndex((c) => c.id === id);
  const swapWith = dir === "up" ? sorted[idx - 1] : sorted[idx + 1];
  if (!swapWith) return;
  const b = writeBatch(db);
  b.update(doc(db, CATEGORIES, id), { position: swapWith.position });
  b.update(doc(db, CATEGORIES, swapWith.id), { position: sorted[idx].position });
  await b.commit();
  await audit(actor, "category.reorder", "category", id, sorted[idx].name);
}

export async function reorderGroups(actor: AppUser, groups: Group[], id: string, dir: "up" | "down"): Promise<void> {
  const sorted = [...groups].sort((a, b) => a.position - b.position);
  const idx = sorted.findIndex((g) => g.id === id);
  const swapWith = dir === "up" ? sorted[idx - 1] : sorted[idx + 1];
  if (!swapWith) return;
  const b = writeBatch(db);
  b.update(doc(db, GROUPS, id), { position: swapWith.position });
  b.update(doc(db, GROUPS, swapWith.id), { position: sorted[idx].position });
  await b.commit();
  await audit(actor, "group.reorder", "group", id, sorted[idx].name);
}

export async function transferCategoryOwnership(actor: AppUser, cat: Category, newOwner: AppUser): Promise<void> {
  await updateDoc(doc(db, CATEGORIES, cat.id), { ownerId: newOwner.uid, ownerName: newOwner.name });
  const msnap = await getDoc(doc(db, MEMBERSHIPS, membershipId(newOwner.uid, cat.id)));
  if (msnap.exists()) await updateDoc(msnap.ref, { role: "owner" });
  await audit(actor, "category.transfer", "category", cat.id, cat.name, `Nouveau propriétaire : ${newOwner.name}`);
}

export async function mergeCategory(actor: AppUser, source: Category, target: Category): Promise<void> {
  const gsnap = await getDocs(query(collection(db, GROUPS), where("categoryId", "==", source.id)));
  const targetGroups = await getDocs(query(collection(db, GROUPS), where("categoryId", "==", target.id)));
  const taken = new Set(targetGroups.docs.map((d) => (d.data() as Group).slug));
  const ops: BatchOp[] = [];
  gsnap.forEach((d) => {
    const g = d.data() as Group;
    const slug = uniqueSlug(g.slug, taken);
    taken.add(slug);
    ops.push({ type: "update", ref: d.ref, data: { categoryId: target.id, categoryName: target.name, slug, lastActivityAt: g.lastActivityAt ?? 0 } });
  });
  ops.push({ type: "delete", ref: doc(db, CATEGORIES, source.id) });
  await commitBatch(ops);
  await audit(actor, "category.merge", "category", source.id, source.name, `Fusionnée dans « ${target.name} »`);
}

export async function deleteCategory(
  actor: AppUser,
  source: Category,
  decisions: Array<{ group: Group; mode: "move" | "archive"; target?: Category }>
): Promise<void> {
  const ops: BatchOp[] = [];
  for (const d of decisions) {
    if (d.mode === "move" && d.target) {
      ops.push({ type: "update", ref: doc(db, GROUPS, d.group.id), data: { categoryId: d.target.id, categoryName: d.target.name } });
    } else {
      // archive when no target category is chosen (or explicitly archived)
      ops.push({ type: "update", ref: doc(db, GROUPS, d.group.id), data: { isArchived: true } });
    }
  }
  ops.push({ type: "delete", ref: doc(db, CATEGORIES, source.id) });
  await commitBatch(ops);
  await audit(actor, "category.delete", "category", source.id, source.name);
}

// ================= Groups =================

export function subscribeGroups(categoryId: string | null, cb: (groups: Group[]) => void, onError?: (e: unknown) => void): () => void {
  const q = categoryId
    ? query(collection(db, GROUPS), where("categoryId", "==", categoryId), limit(300))
    : query(collection(db, GROUPS), limit(500));
  return onSnapshot(q, (qs) => cb(snapList<Group>(qs)), onError);
}

export async function createGroup(user: AppUser, category: Category, name: string, description: string, existing: Group[]): Promise<Group> {
  const slug = uniqueSlug(slugify(name), new Set(existing.map((g) => g.slug)));
  const position = existing.length ? Math.max(...existing.map((g) => g.position)) + 1 : 0;
  const ref = doc(collection(db, GROUPS));
  const data: Omit<Group, "id"> = {
    categoryId: category.id,
    categoryName: category.name,
    name,
    slug,
    description,
    ownerId: user.uid,
    ownerName: user.name,
    position,
    isLocked: false,
    isArchived: false,
    memberCount: 1,
    lastActivityAt: Date.now(),
    createdAt: Date.now(),
  };
  await setDoc(ref, data);
  await setDoc(doc(db, MEMBERSHIPS, membershipId(user.uid, ref.id)), {
    userId: user.uid,
    groupId: ref.id,
    categoryId: category.id,
    role: "owner",
    joinedAt: Date.now(),
  });
  await updateDoc(doc(db, CATEGORIES, category.id), { groupCount: increment(1) });
  await audit(user, "group.create", "group", ref.id, `${category.name} · ${name}`);
  await track(user.uid, "join_group", { groupId: ref.id, categoryId: category.id });
  return { id: ref.id, ...data };
}

export async function updateGroup(actor: AppUser, id: string, patch: Partial<Group>, action = "group.update"): Promise<void> {
  await updateDoc(doc(db, GROUPS, id), patch);
  await audit(actor, action, "group", id, patch.name ?? id);
}

export async function transferGroupOwnership(actor: AppUser, group: Group, newOwner: AppUser): Promise<void> {
  await updateDoc(doc(db, GROUPS, group.id), { ownerId: newOwner.uid, ownerName: newOwner.name });
  const msnap = await getDoc(doc(db, MEMBERSHIPS, membershipId(newOwner.uid, group.id)));
  if (msnap.exists()) await updateDoc(msnap.ref, { role: "owner" });
  await audit(actor, "group.transfer", "group", group.id, `${group.categoryName} · ${group.name}`, `Nouveau propriétaire : ${newOwner.name}`);
}

export async function mergeGroup(actor: AppUser, source: Group, target: Group): Promise<void> {
  const ops: BatchOp[] = [];
  const lessons = await getDocs(query(collection(db, LESSONS), where("groupId", "==", source.id)));
  lessons.forEach((d) => ops.push({ type: "update", ref: d.ref, data: { groupId: target.id } }));
  const msgs = await getDocs(query(collection(db, GROUP_MESSAGES), where("groupId", "==", source.id)));
  msgs.forEach((d) => ops.push({ type: "update", ref: d.ref, data: { groupId: target.id } }));
  const subs = await getDocs(query(collection(db, SUBCATEGORIES), where("groupId", "==", source.id)));
  subs.forEach((d) => ops.push({ type: "update", ref: d.ref, data: { groupId: target.id } }));
  const members = await getDocs(query(collection(db, MEMBERSHIPS), where("groupId", "==", source.id)));
  const targetMembers = await getDocs(query(collection(db, MEMBERSHIPS), where("groupId", "==", target.id)));
  const existing = new Set(targetMembers.docs.map((d) => (d.data() as Membership).userId));
  members.forEach((d) => {
    const m = d.data() as Membership;
    if (!existing.has(m.userId)) {
      ops.push({ type: "set", ref: doc(db, MEMBERSHIPS, membershipId(m.userId, target.id)), data: { ...m, groupId: target.id, categoryId: target.categoryId } });
    }
    ops.push({ type: "delete", ref: d.ref });
  });
  const count = targetMembers.size + members.docs.filter((d) => !existing.has((d.data() as Membership).userId)).length;
  ops.push({ type: "update", ref: doc(db, GROUPS, target.id), data: { memberCount: count } });
  ops.push({ type: "delete", ref: doc(db, GROUPS, source.id) });
  await commitBatch(ops);
  await audit(actor, "group.merge", "group", source.id, `${source.categoryName} · ${source.name}`, `Fusionné dans « ${target.name} »`);
}

export async function deleteGroup(actor: AppUser, group: Group): Promise<void> {
  const ops: BatchOp[] = [];
  const lessons = await getDocs(query(collection(db, LESSONS), where("groupId", "==", group.id)));
  lessons.forEach((d) =>
    ops.push({ type: "update", ref: d.ref, data: { deletedAt: Date.now(), deletedBy: actor.uid, deleteReason: "Groupe supprimé" } })
  );
  const msgs = await getDocs(query(collection(db, GROUP_MESSAGES), where("groupId", "==", group.id)));
  msgs.forEach((d) =>
    ops.push({ type: "update", ref: d.ref, data: { deletedAt: Date.now(), deletedBy: actor.uid, deleteReason: "Groupe supprimé" } })
  );
  const subs = await getDocs(query(collection(db, SUBCATEGORIES), where("groupId", "==", group.id)));
  subs.forEach((d) => ops.push({ type: "delete", ref: d.ref }));
  const members = await getDocs(query(collection(db, MEMBERSHIPS), where("groupId", "==", group.id)));
  members.forEach((d) => ops.push({ type: "delete", ref: d.ref }));
  ops.push({ type: "update", ref: doc(db, CATEGORIES, group.categoryId), data: { groupCount: increment(-1) } });
  ops.push({ type: "delete", ref: doc(db, GROUPS, group.id) });
  await commitBatch(ops);
  await audit(actor, "group.delete", "group", group.id, `${group.categoryName} · ${group.name}`, "Contenu archivé (suppression logique)");
}

// ================= Memberships =================

export function subscribeMyMemberships(uid: string, cb: (list: Membership[]) => void, onError?: (e: unknown) => void): () => void {
  return onSnapshot(query(collection(db, MEMBERSHIPS), where("userId", "==", uid)), (qs) => cb(snapList<Membership>(qs)), onError);
}

export function subscribeAllMemberships(cb: (list: Membership[]) => void, onError?: (e: unknown) => void): () => void {
  return onSnapshot(query(collection(db, MEMBERSHIPS), limit(2000)), (qs) => cb(snapList<Membership>(qs)), onError);
}

export function subscribeGroupMembers(groupId: string, cb: (list: Membership[]) => void): () => void {
  return onSnapshot(query(collection(db, MEMBERSHIPS), where("groupId", "==", groupId)), (qs) => cb(snapList<Membership>(qs)));
}

export function subscribeSubcategoriesAll(cb: (list: Subcategory[]) => void, onError?: (e: unknown) => void): () => void {
  return onSnapshot(query(collection(db, SUBCATEGORIES), limit(300)), (qs) => cb(snapList<Subcategory>(qs)), onError);
}

export async function restoreMessage(actor: AppUser, kind: "group" | "global", msg: ChatMessage): Promise<void> {
  await updateDoc(doc(messagesCol(kind), msg.id), { deletedAt: null, deletedBy: null, deleteReason: null });
  await audit(actor, "message.restore", kind === "group" ? "groupMessage" : "globalMessage", msg.id, "message");
}

export async function joinGroup(user: AppUser, group: Group): Promise<void> {
  await setDoc(doc(db, MEMBERSHIPS, membershipId(user.uid, group.id)), {
    userId: user.uid,
    groupId: group.id,
    categoryId: group.categoryId,
    role: "member",
    joinedAt: Date.now(),
  });
  await track(user.uid, "join_group", { groupId: group.id, categoryId: group.categoryId });
}

export async function leaveGroup(user: AppUser, group: Group, admins: AppUser[], successor?: AppUser): Promise<void> {
  const isOwner = group.ownerId === user.uid;
  if (isOwner && successor) {
    await updateGroup(user, group.id, { ownerId: successor.uid, ownerName: successor.name }, "group.transfer");
    const msnap = await getDoc(doc(db, MEMBERSHIPS, membershipId(successor.uid, group.id)));
    if (msnap.exists()) await updateDoc(msnap.ref, { role: "owner" });
  } else if (isOwner) {
    const admin = admins[0];
    if (admin) {
      await updateGroup(user, group.id, { ownerId: admin.uid, ownerName: admin.name }, "group.transfer");
    }
  }
  await deleteDoc(doc(db, MEMBERSHIPS, membershipId(user.uid, group.id)));
}

export async function adminSetMembership(actor: AppUser, user: AppUser, group: Group, add: boolean): Promise<void> {
  if (add) {
    await setDoc(doc(db, MEMBERSHIPS, membershipId(user.uid, group.id)), {
      userId: user.uid,
      groupId: group.id,
      categoryId: group.categoryId,
      role: "member",
      joinedAt: Date.now(),
    });
    await updateDoc(doc(db, GROUPS, group.id), { memberCount: increment(1) });
  } else {
    await deleteDoc(doc(db, MEMBERSHIPS, membershipId(user.uid, group.id)));
    await updateDoc(doc(db, GROUPS, group.id), { memberCount: increment(-1) });
  }
  await audit(actor, add ? "membership.add" : "membership.remove", "user", user.uid, `${user.name} → ${group.name}`);
}

// ================= Subcategories =================

export function subscribeSubcategories(groupId: string, cb: (list: Subcategory[]) => void, onError?: (e: unknown) => void): () => void {
  return onSnapshot(query(collection(db, SUBCATEGORIES), where("groupId", "==", groupId)), (qs) => {
    const list = snapList<Subcategory>(qs).sort((a, b) => a.position - b.position);
    cb(list);
  }, onError);
}

export async function createSubcategory(actor: AppUser, group: Group, name: string, existing: Subcategory[]): Promise<void> {
  const slug = uniqueSlug(slugify(name), new Set(existing.map((s) => s.slug)));
  const ref = doc(collection(db, SUBCATEGORIES));
  await setDoc(ref, { groupId: group.id, name, slug, position: existing.length });
  await audit(actor, "subcategory.create", "subcategory", ref.id, `${group.name} · ${name}`);
}

export async function deleteSubcategory(actor: AppUser, sub: Subcategory): Promise<void> {
  const ops: BatchOp[] = [];
  const lessons = await getDocs(query(collection(db, LESSONS), where("subcategoryId", "==", sub.id)));
  lessons.forEach((d) => ops.push({ type: "update", ref: d.ref, data: { subcategoryId: null } }));
  const msgs = await getDocs(query(collection(db, GROUP_MESSAGES), where("subcategoryId", "==", sub.id)));
  msgs.forEach((d) => ops.push({ type: "update", ref: d.ref, data: { subcategoryId: null } }));
  ops.push({ type: "delete", ref: doc(db, SUBCATEGORIES, sub.id) });
  await commitBatch(ops);
  await audit(actor, "subcategory.delete", "subcategory", sub.id, sub.name);
}

// ================= Lessons =================

export function subscribeLessons(groupId: string, cb: (list: Lesson[]) => void, onError?: (e: unknown) => void): () => void {
  return onSnapshot(
    query(collection(db, LESSONS), where("groupId", "==", groupId), orderBy("createdAt", "desc"), limit(200)),
    (qs) => cb(snapList<Lesson>(qs)),
    onError
  );
}

export interface LessonInput {
  groupId: string;
  categoryId: string;
  subcategoryId: string | null;
  title: string;
  bodyMd: string;
  tags: string[];
}

export async function createLesson(user: AppUser, input: LessonInput): Promise<string> {
  const ref = await addDoc(collection(db, LESSONS), {
    ...input,
    authorId: user.uid,
    authorName: user.name,
    isPinned: false,
    createdAt: Date.now(),
    editedAt: null,
    deletedAt: null,
    deletedBy: null,
  });
  await updateDoc(doc(db, GROUPS, input.groupId), { lastActivityAt: Date.now() });
  await updateDoc(doc(db, CATEGORIES, input.categoryId), { lastActivityAt: Date.now() });
  await track(user.uid, "lesson_create", { groupId: input.groupId, categoryId: input.categoryId });
  return ref.id;
}

export async function updateLesson(user: AppUser, id: string, patch: { title: string; bodyMd: string; tags: string[]; subcategoryId: string | null }): Promise<void> {
  await updateDoc(doc(db, LESSONS, id), { ...patch, editedAt: Date.now() });
}

export async function setLessonPinned(actor: AppUser, lesson: Lesson, pinned: boolean): Promise<void> {
  await updateDoc(doc(db, LESSONS, lesson.id), { isPinned: pinned });
  await audit(actor, pinned ? "lesson.pin" : "lesson.unpin", "lesson", lesson.id, lesson.title);
}

export async function softDeleteLesson(actor: AppUser, lesson: Lesson, reason: string): Promise<void> {
  await updateDoc(doc(db, LESSONS, lesson.id), { deletedAt: Date.now(), deletedBy: actor.uid, deleteReason: reason });
  await audit(actor, "lesson.hide", "lesson", lesson.id, lesson.title, reason);
}

export async function restoreLesson(actor: AppUser, lesson: Lesson): Promise<void> {
  await updateDoc(doc(db, LESSONS, lesson.id), { deletedAt: null, deletedBy: null, deleteReason: null });
  await audit(actor, "lesson.restore", "lesson", lesson.id, lesson.title);
}

export async function hardDeleteLesson(actor: AppUser, lesson: Lesson): Promise<void> {
  // Also remove the lesson's attachments (metadata + chunk documents).
  try {
    const atts = await getDocs(query(collection(db, LESSONS, lesson.id, "attachments"), limit(200)));
    const ops: BatchOp[] = [];
    for (const a of atts.docs) {
      const parts = await getDocs(query(collection(a.ref, "chunks"), limit(500)));
      parts.forEach((c) => ops.push({ type: "delete", ref: c.ref }));
      ops.push({ type: "delete", ref: a.ref });
    }
    await commitBatch(ops);
  } catch {
    // cleanup is best-effort; the lesson doc itself must still be removed
  }
  await deleteDoc(doc(db, LESSONS, lesson.id));
  await audit(actor, "lesson.delete", "lesson", lesson.id, lesson.title);
}

// ================= Lesson attachments (fichiers : PDF, Word, PowerPoint…) =================
// Files are stored as ordered chunks (Firestore Bytes) under
// lessons/{lid}/attachments/{aid}/chunks/{i} — no Firebase Storage needed,
// access is enforced by Firestore security rules (same audience as lessons).

const ATTACHMENTS = "attachments";

export function validateAttachmentFile(file: File): string | null {
  const ext = attachmentExt(file.name);
  if (!file.name || file.name.length > 180) return "Nom de fichier trop long";
  if (!(ATTACHMENT_ALLOWED_EXT as readonly string[]).includes(ext)) return `Type non autorisé — formats acceptés : ${ATTACHMENT_ALLOWED_EXT.join(", ").toUpperCase()}`;
  if (file.size === 0) return "Fichier vide";
  if (file.size > ATTACHMENT_MAX_BYTES) return `Fichier trop volumineux — maximum ${formatFileSize(ATTACHMENT_MAX_BYTES)}`;
  return null;
}

export function subscribeAttachments(lessonId: string, cb: (list: AttachmentMeta[]) => void, onError?: (e: unknown) => void): () => void {
  return onSnapshot(
    query(collection(db, LESSONS, lessonId, ATTACHMENTS), orderBy("createdAt", "asc"), limit(50)),
    (qs) => cb(snapList<AttachmentMeta>(qs)),
    onError
  );
}

/** One-shot fetch of a lesson's attachment metadata (used to pick AI sources for fiches). */
export async function getLessonAttachments(lessonId: string): Promise<AttachmentMeta[]> {
  const qs = await getDocs(query(collection(db, LESSONS, lessonId, ATTACHMENTS), orderBy("createdAt", "asc"), limit(50)));
  return snapList<AttachmentMeta>(qs);
}

export async function uploadAttachment(
  user: AppUser,
  lessonId: string,
  file: File,
  onProgress?: (done: number, total: number) => void
): Promise<void> {
  const invalid = validateAttachmentFile(file);
  if (invalid) throw new Error(invalid);
  const ext = attachmentExt(file.name);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const total = Math.ceil(bytes.length / ATTACHMENT_CHUNK_BYTES);
  const attCol = collection(db, LESSONS, lessonId, ATTACHMENTS);
  const metaRef = doc(attCol);
  await setDoc(metaRef, {
    nom: file.name.trim().slice(0, 180),
    taille: file.size,
    mime: ATTACHMENT_MIME[ext] ?? "application/octet-stream",
    chunks: total,
    uploadedBy: user.uid,
    uploaderName: user.name,
    createdAt: Date.now(),
  });
  try {
    let done = 0;
    for (let g = 0; g < total; g += ATTACHMENT_CHUNKS_PER_BATCH) {
      const b = writeBatch(db);
      for (let i = g; i < Math.min(g + ATTACHMENT_CHUNKS_PER_BATCH, total); i++) {
        b.set(doc(attCol, metaRef.id, "chunks", String(i)), { i, data: Bytes.fromUint8Array(bytes.subarray(i * ATTACHMENT_CHUNK_BYTES, Math.min((i + 1) * ATTACHMENT_CHUNK_BYTES, bytes.length))) });
      }
      await b.commit();
      done = Math.min(g + ATTACHMENT_CHUNKS_PER_BATCH, total);
      onProgress?.(done, total);
    }
    try {
      await updateDoc(doc(db, LESSONS, lessonId), { attachmentsCount: increment(1) });
    } catch {
      // counter is cosmetic
    }
  } catch (e) {
    // remove the partial attachment so nothing broken is listed
    try {
      const parts = await getDocs(query(collection(attCol, metaRef.id, "chunks"), limit(500)));
      const ops: BatchOp[] = parts.docs.map((d) => ({ type: "delete", ref: d.ref }));
      ops.push({ type: "delete", ref: metaRef });
      await commitBatch(ops);
    } catch {
      // best effort
    }
    throw e;
  }
}

export async function fetchAttachmentBlob(
  lessonId: string,
  att: AttachmentMeta,
  onProgress?: (done: number, total: number) => void
): Promise<Blob> {
  const qs = await getDocs(query(collection(db, LESSONS, lessonId, ATTACHMENTS, att.id, "chunks"), orderBy("i"), limit(500)));
  const parts: Uint8Array[] = [];
  let done = 0;
  qs.forEach((d) => {
    parts.push((d.data().data as Bytes).toUint8Array());
    done++;
    onProgress?.(done, att.chunks);
  });
  if (parts.length !== att.chunks) throw new Error("Pièce jointe incomplète");
  return new Blob(parts as unknown as BlobPart[], { type: att.mime });
}

export async function deleteAttachment(actor: AppUser, lessonId: string, att: AttachmentMeta): Promise<void> {
  const parts = await getDocs(query(collection(db, LESSONS, lessonId, ATTACHMENTS, att.id, "chunks"), limit(500)));
  const ops: BatchOp[] = parts.docs.map((d) => ({ type: "delete", ref: d.ref }));
  ops.push({ type: "delete", ref: doc(db, LESSONS, lessonId, ATTACHMENTS, att.id) });
  await commitBatch(ops);
  try {
    await updateDoc(doc(db, LESSONS, lessonId), { attachmentsCount: increment(-1) });
  } catch {
    // counter is cosmetic
  }
  if (att.uploadedBy !== actor.uid) {
    await audit(actor, "attachment.delete", "attachment", att.id, att.nom);
  }
}

// ================= Messages =================

function messagesCol(kind: "group" | "global") {
  return collection(db, kind === "group" ? GROUP_MESSAGES : GLOBAL_MESSAGES);
}

export function subscribeMessages(kind: "group" | "global", groupId: string | null, cb: (list: ChatMessage[]) => void, onError?: (e: unknown) => void): () => void {
  const q =
    kind === "group"
      ? query(collection(db, GROUP_MESSAGES), where("groupId", "==", groupId!), orderBy("createdAt", "desc"), limit(150))
      : query(collection(db, GLOBAL_MESSAGES), orderBy("createdAt", "desc"), limit(150));
  return onSnapshot(
    q,
    (qs) => cb(snapList<ChatMessage>(qs).reverse()),
    onError
  );
}

export async function sendMessage(user: AppUser, kind: "group" | "global", body: string, opts?: { groupId?: string; categoryId?: string; subcategoryId?: string | null }): Promise<void> {
  const data: DocumentData = {
    authorId: user.uid,
    authorName: user.name,
    body,
    createdAt: Date.now(),
    editedAt: null,
    deletedAt: null,
    deletedBy: null,
  };
  if (kind === "group" && opts?.groupId) {
    data.groupId = opts.groupId;
    data.subcategoryId = opts.subcategoryId ?? null;
  }
  await addDoc(messagesCol(kind), data);
  if (kind === "group" && opts?.groupId) {
    await updateDoc(doc(db, GROUPS, opts.groupId), { lastActivityAt: Date.now() });
    if (opts.categoryId) await updateDoc(doc(db, CATEGORIES, opts.categoryId), { lastActivityAt: Date.now() });
    await track(user.uid, "message_post", { groupId: opts.groupId, categoryId: opts.categoryId });
  } else {
    await track(user.uid, "global_message_post");
  }
}

export async function editMessage(kind: "group" | "global", id: string, body: string): Promise<void> {
  await updateDoc(doc(messagesCol(kind), id), { body, editedAt: Date.now() });
}

export async function softDeleteMessage(actor: AppUser, kind: "group" | "global", msg: ChatMessage, reason: string): Promise<void> {
  await updateDoc(doc(messagesCol(kind), msg.id), { deletedAt: Date.now(), deletedBy: actor.uid, deleteReason: reason });
  const label = kind === "group" ? "message de groupe" : "message global";
  await audit(actor, "message.hide", kind === "group" ? "groupMessage" : "globalMessage", msg.id, label, reason);
}

export async function hardDeleteMessage(actor: AppUser, kind: "group" | "global", msg: ChatMessage): Promise<void> {
  await deleteDoc(doc(messagesCol(kind), msg.id));
  await audit(actor, "message.delete", kind === "group" ? "groupMessage" : "globalMessage", msg.id, "message");
}

// ================= Revision sheets =================

export function subscribeMySheets(uid: string, cb: (list: RevisionSheet[]) => void, onError?: (e: unknown) => void): () => void {
  return onSnapshot(query(collection(db, SHEETS), where("userId", "==", uid), orderBy("createdAt", "desc")), (qs) => cb(snapList<RevisionSheet>(qs)), onError);
}

export interface SheetInput {
  title: string;
  sourceRefs: string[];
  sourceFiles?: string[]; // "lessonId/attachmentId" — pièces jointes utilisées comme sources
  template: string;
  model: string;
  contentMd: string;
}

export async function saveSheet(user: AppUser, input: SheetInput): Promise<string> {
  const ref = await addDoc(collection(db, SHEETS), { ...input, userId: user.uid, createdAt: Date.now(), updatedAt: Date.now() });
  await track(user.uid, "ai_generate");
  return ref.id;
}

export async function updateSheet(id: string, patch: Partial<SheetInput>): Promise<void> {
  await updateDoc(doc(db, SHEETS, id), { ...patch, updatedAt: Date.now() });
}

export async function deleteSheet(id: string): Promise<void> {
  await deleteDoc(doc(db, SHEETS, id));
}
