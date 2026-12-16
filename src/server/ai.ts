import { providerPreset } from "@/lib/constants";

export interface AiCredential {
  provider: string;
  baseUrl: string;
  model: string;
  apiKey: string;
}

export interface SourceLesson {
  title: string;
  bodyMd: string;
}

export interface SourceFile {
  nom: string;
  text: string;
}

const MAX_LESSON_CHARS = 12_000;
const MAX_FILE_CHARS = 14_000; // per attachment
const MAX_FILES = 12; // safety net; the route already caps the request
const MAX_LESSON_POOL = 24_000; // lesson bodies keep the historical budget
const MAX_FILE_POOL = 36_000; // attachments get their own, larger pool — total prompt ≤ 60k chars

export function promptFor(template: string, instructions: string, customPrompt: string, lessons: SourceLesson[], files: SourceFile[] = []): { system: string; user: string } {
  let system: string;
  switch (template) {
    case "vocabulaire":
      system =
        "Tu es un assistant pédagogique LLCER (Langues, Littératures et Civilisations Étrangères). Rédige en markdown. Produis un tableau de vocabulaire « | Français | Langue cible | Exemple d'usage | », organisé par thèmes (titres ##). 40 à 80 entrées selon les sources. N'invente pas de contenu hors sources.";
      break;
    case "resume":
      system =
        "Tu es un assistant pédagogique LLCER. Rédige en markdown un résumé structuré : ## Vue d'ensemble / ## Points principaux / ## Définitions importantes / ## À retenir pour l'examen. Sois fidèle aux sources.";
      break;
    case "custom":
      system =
        "Tu es un assistant pédagogique LLCER. Suis précisément les consignes de l'utilisateur et rédige la réponse en markdown, à partir des sources fournies (leçons et documents joints).";
      break;
    case "fiche":
    default:
      system =
        "Tu es un assistant pédagogique expert en langues pour des étudiants LLCER (Langues, Littératures et Civilisations Étrangères). Rédige en markdown avec des titres ##. Structure obligatoire : ## Notions clés / ## Vocabulaire essentiel (tableau terme | traduction | exemple) / ## Points de grammaire / ## Exemples de phrases / ## Erreurs fréquentes à éviter / ## Questions d'entraînement (5 questions avec réponses brèves). Sois concis, précis, orienté révision d'examen. Utilise la langue des leçons pour les exemples.";
      break;
  }
  if (template === "custom" && customPrompt.trim()) {
    system = `${system}\n\nConsignes personnalisées : ${customPrompt.trim().slice(0, 2000)}`;
  }
  if (instructions.trim()) {
    system = `${system}\n\nContexte donné par l'étudiant (niveau, examen, langue…) : ${instructions.trim().slice(0, 1000)}`;
  }

  const parts: string[] = [];
  let total = 0;
  for (const l of lessons) {
    const body = l.bodyMd.length > MAX_LESSON_CHARS ? `${l.bodyMd.slice(0, MAX_LESSON_CHARS)}…[tronquée]` : l.bodyMd;
    const block = `### Leçon : ${l.title}\n${body}`;
    if (total + block.length > MAX_LESSON_POOL) break;
    total += block.length;
    parts.push(block);
  }

  // Attachment texts: separate budget so lesson bodies are never crowded out by a big PDF.
  const fileParts: string[] = [];
  let fileTotal = 0;
  for (const f of files.slice(0, MAX_FILES)) {
    const body = f.text.length > MAX_FILE_CHARS ? `${f.text.slice(0, MAX_FILE_CHARS)}…[tronquée]` : f.text;
    const block = `### Document joint : ${f.nom}\n${body}`;
    if (fileTotal + block.length > MAX_FILE_POOL) break;
    fileTotal += block.length;
    fileParts.push(block);
  }

  const lessonSection = parts.length > 0 ? `Sources (leçons partagées par la classe) :\n\n${parts.join("\n\n---\n\n")}` : "";
  const fileSection = fileParts.length > 0 ? `Sources (documents joints aux leçons) :\n\n${fileParts.join("\n\n---\n\n")}` : "";
  const sections = [lessonSection, fileSection].filter(Boolean);
  const user = `${sections.join("\n\n---\n\n")}\n\n---\n\nGénère le document demandé à partir de ces sources.`;
  return { system, user };
}

function providerKind(cred: AiCredential): "openai-compatible" | "anthropic" {
  return providerPreset(cred.provider)?.kind ?? "openai-compatible";
}

function frError(status: number, bodyText: string): string {
  let detail = "";
  try {
    const j = JSON.parse(bodyText) as { error?: { message?: string } };
    detail = j.error?.message ?? "";
  } catch {
    detail = bodyText.slice(0, 160);
  }
  if (status === 401 || status === 403) return "Clé API invalide ou non autorisée par le fournisseur.";
  if (status === 429) return "Quota ou limite de débit atteint chez le fournisseur. Réessayez plus tard.";
  if (status === 404) return "Modèle ou URL introuvable. Vérifiez le nom du modèle.";
  return `Erreur du fournisseur (${status})${detail ? ` : ${detail}` : ""}`;
}

function authHeaders(cred: AiCredential): Record<string, string> {
  if (providerKind(cred) === "anthropic") {
    return {
      "x-api-key": cred.apiKey,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    };
  }
  return { authorization: `Bearer ${cred.apiKey}`, "content-type": "application/json" };
}

/** Streams text deltas; calls onDelta with each token. Throws Error with French message on failure. */
export async function streamGeneration(
  cred: AiCredential,
  system: string,
  user: string,
  onDelta: (text: string) => void,
  signal?: AbortSignal
): Promise<void> {
  const anthropic = providerKind(cred) === "anthropic";
  const url = anthropic ? `${cred.baseUrl}/v1/messages` : `${cred.baseUrl}/chat/completions`;
  const body = anthropic
    ? {
        model: cred.model,
        max_tokens: 4096,
        stream: true,
        system,
        messages: [{ role: "user", content: user }],
      }
    : {
        model: cred.model,
        stream: true,
        temperature: 0.4,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      };

  const upstream = await fetch(url, {
    method: "POST",
    headers: authHeaders(cred),
    body: JSON.stringify(body),
    signal,
  });

  if (!upstream.ok || !upstream.body) {
    const text = await upstream.text().catch(() => "");
    throw new Error(frError(upstream.status, text));
  }

  const reader = upstream.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const handleEvent = (data: string) => {
    if (!data || data === "[DONE]") return;
    try {
      const json = JSON.parse(data) as {
        choices?: Array<{ delta?: { content?: string } }>;
        delta?: { text?: string };
        type?: string;
      };
      if (anthropic) {
        if (json.type === "content_block_delta" && json.delta?.text) onDelta(json.delta.text);
      } else {
        const t = json.choices?.[0]?.delta?.content;
        if (t) onDelta(t);
      }
    } catch {
      // ignore malformed keep-alive lines
    }
  };

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed.startsWith("data:")) handleEvent(trimmed.slice(5).trim());
    }
  }
  if (buffer.trim().startsWith("data:")) handleEvent(buffer.trim().slice(5).trim());
}

/** Lightweight connectivity/key test. */
export async function testConnection(cred: AiCredential): Promise<{ ok: boolean; error?: string }> {
  const anthropic = providerKind(cred) === "anthropic";
  try {
    if (anthropic) {
      const res = await fetch(`${cred.baseUrl}/v1/messages`, {
        method: "POST",
        headers: authHeaders(cred),
        body: JSON.stringify({ model: cred.model, max_tokens: 1, messages: [{ role: "user", content: "ping" }] }),
      });
      if (!res.ok) return { ok: false, error: frError(res.status, await res.text().catch(() => "")) };
      return { ok: true };
    }
    const res = await fetch(`${cred.baseUrl}/models`, { headers: authHeaders(cred) });
    if (!res.ok) return { ok: false, error: frError(res.status, await res.text().catch(() => "")) };
    return { ok: true };
  } catch {
    return { ok: false, error: "Impossible de joindre le fournisseur (URL invalide ou réseau indisponible)." };
  }
}

export function missingCredentialError(): string {
  return "Aucune clé API configurée. Renseignez-la dans Profil → Intelligence artificielle.";
}

export function invalidBaseUrlError(): string {
  return "URL de base du fournisseur invalide. Vérifiez vos réglages IA.";
}
