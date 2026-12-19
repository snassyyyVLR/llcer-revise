export type Role = "admin" | "member";
export type UserStatus = "active" | "pending" | "suspended" | "banned";

export interface AppUser {
  uid: string;
  email: string;
  name: string;
  role: Role;
  status: UserStatus;
  createdAt: number;
  lastActiveAt: number;
  readState: Record<string, number>;
}

export interface PublicSettings {
  siteName: string;
  allowlistDomains: string[];
  approvalMode: boolean;
  selfServiceCategories: boolean;
  selfServiceGroups: boolean;
  aiEnabled: boolean;
  globalChatEnabled: boolean;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  description: string;
  ownerId: string;
  ownerName: string;
  position: number;
  isLocked: boolean;
  isArchived: boolean;
  groupCount: number;
  lastActivityAt: number;
  createdAt: number;
}

export interface Group {
  id: string;
  categoryId: string;
  categoryName: string;
  name: string;
  slug: string;
  description: string;
  ownerId: string;
  ownerName: string;
  position: number;
  isLocked: boolean;
  isArchived: boolean;
  memberCount: number;
  lastActivityAt: number;
  createdAt: number;
}

export interface Membership {
  id: string;
  userId: string;
  groupId: string;
  categoryId: string;
  role: "member" | "owner";
  joinedAt: number;
}

export interface Subcategory {
  id: string;
  groupId: string;
  name: string;
  slug: string;
  position: number;
}

export interface Lesson {
  id: string;
  groupId: string;
  subcategoryId: string | null;
  authorId: string;
  authorName: string;
  title: string;
  bodyMd: string;
  tags: string[];
  isPinned: boolean;
  attachmentsCount?: number;
  createdAt: number;
  editedAt: number | null;
  deletedAt: number | null;
  deletedBy: string | null;
  deleteReason?: string;
}

export interface AttachmentMeta {
  id: string;
  nom: string;
  taille: number;
  mime: string;
  chunks: number;
  uploadedBy: string;
  uploaderName: string;
  createdAt: number;
}

export interface ChatMessage {
  id: string;
  groupId?: string;
  subcategoryId?: string | null;
  authorId: string;
  authorName: string;
  body: string;
  createdAt: number;
  editedAt: number | null;
  deletedAt: number | null;
  deletedBy: string | null;
  deleteReason?: string;
}

export interface RevisionSheet {
  id: string;
  userId: string;
  title: string;
  sourceRefs: string[];
  /** "lessonId/attachmentId" — pièces jointes de leçons utilisées comme sources IA (facultatif). */
  sourceFiles?: string[];
  template: string;
  model: string;
  contentMd: string;
  createdAt: number;
  updatedAt: number;
}

export interface ApiCredentialMeta {
  provider: string;
  baseUrl: string;
  model: string;
  keyHint: string;
  updatedAt: number;
}

/** Website-provided free generation mode, as exposed by GET /api/ai/config (never includes the key). */
export interface SiteAiInfo {
  available: boolean;
  model?: string;
  label?: string;
  hourlyLimit?: number;
  dailyLimit?: number;
  sharedDailyLimit?: number;
}

export type AnnouncementLevel = "info" | "moyen" | "critique";

export interface Announcement {
  id: string;
  title: string;
  body: string;
  /** Bleu = info, orange = important, rouge = très important (non masquable). */
  level: AnnouncementLevel;
  active: boolean;
  createdBy: string;
  createdByName: string;
  createdAt: number;
  updatedAt: number;
  /** Timestamp d'expiration (fin de journée) — null = affichée jusqu'à désactivation. */
  expiresAt: number | null;
}

export interface AuditEntry {
  id: string;
  actorId: string;
  actorName: string;
  action: string;
  targetType: string;
  targetId: string;
  targetLabel: string;
  reason?: string;
  createdAt: number;
}

export interface UsageEvent {
  id: string;
  userId: string;
  type: string;
  groupId?: string;
  categoryId?: string;
  createdAt: number;
}
