import type { AnnouncementLevel, PublicSettings } from "./types";

export const APP_NAME_DEFAULT = "LLCER Revise";

export const DEFAULT_SETTINGS: PublicSettings = {
  siteName: APP_NAME_DEFAULT,
  allowlistDomains: [],
  approvalMode: false,
  selfServiceCategories: true,
  selfServiceGroups: true,
  aiEnabled: true,
  globalChatEnabled: true,
};

export interface AiProviderPreset {
  id: string;
  label: string;
  kind: "openai-compatible" | "anthropic";
  baseUrl: string;
  baseUrlEditable: boolean;
  baseUrlPlaceholder?: string;
  defaultModel: string;
  models: string[];
  hint?: string;
}

export const AI_PROVIDERS: AiProviderPreset[] = [
  {
    id: "openai",
    label: "OpenAI",
    kind: "openai-compatible",
    baseUrl: "https://api.openai.com/v1",
    baseUrlEditable: false,
    defaultModel: "gpt-4o-mini",
    models: ["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini", "gpt-4.1", "o4-mini"],
  },
  {
    id: "anthropic",
    label: "Anthropic",
    kind: "anthropic",
    baseUrl: "https://api.anthropic.com",
    baseUrlEditable: false,
    defaultModel: "claude-3-5-haiku-latest",
    models: ["claude-3-5-haiku-latest", "claude-3-5-sonnet-latest", "claude-3-7-sonnet-latest"],
  },
  {
    id: "zai",
    label: "Z.ai (GLM)",
    kind: "openai-compatible",
    baseUrl: "https://api.z.ai/api/paas/v4",
    baseUrlEditable: false,
    defaultModel: "glm-4.7-flash",
    models: ["glm-4.7-flash", "glm-4.5-flash", "glm-4.7", "glm-5.3-flash", "glm-5.4"],
    hint: "Clé API Z.ai — GLM-4.7-Flash est gratuit côté Z.ai (limites visibles dans votre console Z.ai).",
  },
  {
    id: "tokenharbor",
    label: "TokenHarbor",
    kind: "openai-compatible",
    baseUrl: "",
    baseUrlEditable: true,
    baseUrlPlaceholder: "https://…/v1 (compatible OpenAI)",
    defaultModel: "gpt-4o-mini",
    models: [],
    hint: "Agrégateur compatible OpenAI : renseignez votre URL de base et votre modèle.",
  },
  {
    id: "custom",
    label: "Personnalisé / auto-hébergé",
    kind: "openai-compatible",
    baseUrl: "",
    baseUrlEditable: true,
    baseUrlPlaceholder: "http://localhost:11434/v1 (Ollama, vLLM, LM Studio…)",
    defaultModel: "",
    models: [],
    hint: "Toute API compatible OpenAI : Ollama, vLLM, LM Studio…",
  },
];

export function providerPreset(id: string): AiProviderPreset | undefined {
  return AI_PROVIDERS.find((p) => p.id === id);
}

export interface SheetTemplate {
  id: string;
  label: string;
  desc: string;
}

export const SHEET_TEMPLATES: SheetTemplate[] = [
  {
    id: "fiche",
    label: "Fiche de révision",
    desc: "Notions clés, vocabulaire, grammaire, exemples, erreurs fréquentes, questions",
  },
  { id: "vocabulaire", label: "Vocabulaire", desc: "Tableau thématique avec traductions et exemples" },
  { id: "resume", label: "Résumé", desc: "Résumé structuré des leçons sélectionnées" },
  { id: "custom", label: "Prompt personnalisé", desc: "Vos propres consignes" },
];

export const PIN_LIMIT = 3;
export const READ_KEY_GLOBAL = "global";

// ---------- Annonces (bandeau du site, géré depuis le panel admin) ----------

export const ANNOUNCEMENT_TITLE_MAX = 120;
export const ANNOUNCEMENT_BODY_MAX = 1500;
export const ANNOUNCEMENT_MAX_VISIBLE = 3;

export interface AnnouncementLevelMeta {
  id: AnnouncementLevel;
  label: string;
  desc: string;
}

export const ANNOUNCEMENT_LEVELS: AnnouncementLevelMeta[] = [
  { id: "info", label: "Info", desc: "Information générale, rappel, nouveauté" },
  { id: "moyen", label: "Important", desc: "Changement, échéance, consigne" },
  { id: "critique", label: "Très important", desc: "Urgence, examen — non masquable" },
];

/** Convertit une date « yyyy-mm-dd » en timestamp de fin de journée, ou null si vide/invalide. */
export function announcementExpiryFrom(dateStr: string): number | null {
  if (!dateStr) return null;
  const t = new Date(`${dateStr}T23:59:59`).getTime();
  return Number.isFinite(t) ? t : null;
}

/** Ramène un timestamp d'expiration au format « yyyy-mm-dd » du jour local correspondant. */
export function announcementExpiryToDate(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// ---------- Pièces jointes des leçons (stockées en blocs dans Firestore) ----------

export const ATTACHMENT_MAX_BYTES = 20 * 1024 * 1024; // 20 Mo
export const ATTACHMENT_MAX_PER_LESSON = 10;
export const ATTACHMENT_CHUNK_BYTES = 768 * 1024; // reste sous la limite de 1 Mio par document
export const ATTACHMENT_CHUNKS_PER_BATCH = 6;

export const ATTACHMENT_ALLOWED_EXT = ["pdf", "doc", "docx", "odt", "ppt", "pptx", "odp", "txt"] as const;

export const ATTACHMENT_MIME: Record<string, string> = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  odt: "application/vnd.oasis.opendocument.text",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  odp: "application/vnd.oasis.opendocument.presentation",
  txt: "text/plain",
};

export function attachmentExt(nom: string): string {
  const m = nom.toLowerCase().match(/\.([a-z0-9]+)$/);
  return m ? m[1] : "";
}

// ---------- Fiches IA : pièces jointes utilisables comme sources ----------

// Extensions dont le texte peut être extrait côté serveur pour la génération de fiches.
// Les formats binaires hérités (.doc/.ppt/.odp) et les PDF scannés ne donnent pas de texte fiable.
export const AI_EXTRACTABLE_EXT = ["pdf", "docx", "odt", "pptx", "txt"] as const;

export function isExtractableExt(ext: string): boolean {
  return (AI_EXTRACTABLE_EXT as readonly string[]).includes(ext);
}
