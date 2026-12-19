import { NextResponse } from "next/server";
import { verifyUser } from "@/server/auth";
import { decryptForUser } from "@/server/crypto";
import { fsBatchGetLessons, fsFetchAttachmentFile, fsGet, fsGetSettings, FirestoreApiError } from "@/server/firestore";
import { extractAttachmentText } from "@/server/extract";
import { checkQuota, consumeQuota, rateLimit, releaseQuota, type QuotaCheck, type QuotaRule } from "@/server/ratelimit";
import { missingCredentialError, promptFor, siteAiConfig, siteAiLimits, streamGeneration, type AiCredential, type SourceFile } from "@/server/ai";

export const runtime = "nodejs";
export const maxDuration = 120;

interface GenerateBody {
  refs?: string[];
  files?: string[]; // "lessonId/attachmentId"
  template?: string;
  instructions?: string;
  customPrompt?: string;
  /** "site" = free generation with the website's GLM key; "byok" = the user's own encrypted key (default). */
  mode?: "site" | "byok";
}

const FILE_REF_RE = /^[A-Za-z0-9_-]{1,64}\/[A-Za-z0-9_-]{1,64}$/;
const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;
const BYOK_HOURLY_LIMIT = 10;

function jsonError(message: string, status: number, headers?: Record<string, string>) {
  return NextResponse.json({ error: message }, { status, headers });
}

/** Per-user hourly/daily caps + shared class-wide caps for the website-provided free mode. */
function siteQuotaRules(uid: string): QuotaRule[] {
  const limits = siteAiLimits();
  return [
    { key: `site:h:${uid}`, limit: limits.userHourly, windowMs: HOUR_MS },
    { key: `site:d:${uid}`, limit: limits.userDaily, windowMs: DAY_MS },
    { key: `site:g:m`, limit: limits.globalPerMinute, windowMs: 60_000 },
    { key: `site:g:d`, limit: limits.globalDaily, windowMs: DAY_MS },
  ];
}

function quotaError(result: QuotaCheck, mode: "site" | "byok") {
  const rule = result.failed;
  const resetAt = result.resetAt ?? Date.now() + 60_000;
  let message: string;
  if (mode === "byok" || !rule) {
    message = `Limite atteinte (${BYOK_HOURLY_LIMIT} générations par heure). Réessayez plus tard.`;
  } else if (rule.key.startsWith("site:g:d")) {
    message = "Le quota gratuit du site est épuisé pour aujourd'hui. Réessayez demain ou utilisez votre propre clé API.";
  } else if (rule.key.startsWith("site:g:m")) {
    message = "Le service gratuit est très sollicité (trop de demandes simultanées). Réessayez dans une minute ou utilisez votre propre clé API.";
  } else if (rule.key.startsWith("site:h:")) {
    message = `Limite gratuite atteinte (${rule.limit} génération${rule.limit > 1 ? "s" : ""} par heure). Réessayez plus tard ou utilisez votre propre clé API.`;
  } else {
    message = `Limite gratuite atteinte (${rule.limit} génération${rule.limit > 1 ? "s" : ""} par jour). Réessayez demain ou utilisez votre propre clé API.`;
  }
  const retryAfter = Math.max(1, Math.ceil((resetAt - Date.now()) / 1000));
  return jsonError(message, 429, { "retry-after": String(Math.min(retryAfter, 86_400)) });
}

export async function POST(req: Request) {
  const user = await verifyUser(req);
  if (!user) return jsonError("Non authentifié.", 401);
  // Light request-rate guard; the actual generation quota is consumed once the prompt is ready.
  if (!rateLimit(`genreq:${user.uid}`, 30, 60_000)) {
    return jsonError("Trop de demandes de génération. Réessayez dans une minute.", 429);
  }
  const token = (req.headers.get("authorization") ?? "").slice(7).trim();

  let body: GenerateBody;
  try {
    body = (await req.json()) as GenerateBody;
  } catch {
    return jsonError("Requête invalide.", 400);
  }

  const refs = (body.refs ?? []).filter((r) => typeof r === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(r)).slice(0, 20);
  const fileRefs = [...new Set((body.files ?? []).filter((r) => typeof r === "string" && FILE_REF_RE.test(r)))].slice(0, 12);
  if (refs.length === 0 && fileRefs.length === 0) return jsonError("Sélectionnez au moins une leçon ou un fichier joint comme source.", 400);
  const template = ["fiche", "vocabulaire", "resume", "custom"].includes(body.template ?? "") ? body.template! : "fiche";
  const instructions = String(body.instructions ?? "").slice(0, 1000);
  const customPrompt = String(body.customPrompt ?? "").slice(0, 2000);
  const mode: "site" | "byok" = body.mode === "site" ? "site" : "byok";

  try {
    // Feature toggle
    const settings = await fsGetSettings(token);
    if (settings && settings.aiEnabled === false) {
      return jsonError("La génération de fiches est désactivée par l'administrateur.", 403);
    }

    // Website-provided free mode (server-side GLM key) — optional, disabled when GLM_API_KEY is unset.
    const site = mode === "site" ? siteAiConfig() : null;
    if (mode === "site" && !site) {
      return jsonError(
        "La génération gratuite n'est pas disponible pour le moment. Configurez votre propre clé API dans Profil → Intelligence artificielle.",
        503
      );
    }

    const rules: QuotaRule[] =
      mode === "site" ? siteQuotaRules(user.uid) : [{ key: `gen:${user.uid}`, limit: BYOK_HOURLY_LIMIT, windowMs: HOUR_MS }];
    // Fail fast before reading lessons/attachments when the quota is already exhausted.
    const precheck = checkQuota(rules);
    if (!precheck.ok) return quotaError(precheck, mode);

    // Credentials (encrypted at rest, decrypted in memory only) — or the server-side free credential.
    let cred: AiCredential;
    if (mode === "site") {
      cred = site!;
    } else {
      const credDoc = await fsGet(`apiCredentials/${user.uid}`, token);
      if (!credDoc || typeof credDoc.ciphertext !== "string") {
        return jsonError(missingCredentialError(), 400);
      }
      cred = {
        provider: String(credDoc.provider ?? ""),
        baseUrl: String(credDoc.baseUrl ?? ""),
        model: String(credDoc.model ?? ""),
        apiKey: decryptForUser(user.uid, {
          ciphertext: String(credDoc.ciphertext),
          iv: String(credDoc.iv ?? ""),
          tag: String(credDoc.tag ?? ""),
        }),
      };
      if (!cred.baseUrl || !cred.model) return jsonError(missingCredentialError(), 400);
    }

    // Sources fetched under the caller's own identity (rules apply)
    const lessons = await fsBatchGetLessons(refs, token);
    if (lessons.length === 0 && fileRefs.length === 0) return jsonError("Leçons sources introuvables.", 404);

    // Attachment texts: fetched and extracted under the caller's token as well.
    // Failures are reported back via a header so the UI can warn without polluting the fiche.
    const sourceFiles: SourceFile[] = [];
    const included: string[] = [];
    const skipped: Array<{ nom: string; reason: string }> = [];
    for (const ref of fileRefs) {
      const slash = ref.indexOf("/");
      const lid = ref.slice(0, slash);
      const aid = ref.slice(slash + 1);
      try {
        const att = await fsFetchAttachmentFile(lid, aid, token);
        if (!att) {
          skipped.push({ nom: aid, reason: "introuvable ou incomplète" });
          continue;
        }
        const result = await extractAttachmentText(att.buffer, att.nom);
        if (result.error || result.text.trim().length < 40) {
          skipped.push({ nom: att.nom, reason: result.error ?? "aucun texte extractible" });
          continue;
        }
        sourceFiles.push({ nom: att.nom, text: result.text });
        included.push(att.nom);
      } catch (err) {
        // Never let one bad file fail the whole generation — report and move on.
        const reason =
          err instanceof FirestoreApiError
            ? `lecture Firestore ${err.status}${err.detail ? ` — ${err.detail}` : ""}`
            : "lecture impossible";
        console.error(`[ai/generate] attachment ${ref}:`, reason);
        skipped.push({ nom: aid, reason });
      }
    }

    const { system, user: userPrompt } = promptFor(template, instructions, customPrompt, lessons, sourceFiles);

    // Consume the quota atomically (all rules or none) right before calling the provider.
    const consumed = consumeQuota(rules);
    if (!consumed.ok) return quotaError(consumed, mode);
    const quotaKeys = rules.map((r) => r.key);
    let emitted = false;

    // Stream text deltas to the client
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        try {
          await streamGeneration(
            cred,
            system,
            userPrompt,
            (delta) => {
              emitted = true;
              controller.enqueue(encoder.encode(delta));
            },
            req.signal
          );
          controller.close();
        } catch (err) {
          // Nothing reached the user: do not count a failed attempt against the quota.
          if (!emitted) releaseQuota(quotaKeys);
          const msg = err instanceof Error ? err.message : "Erreur de génération.";
          controller.enqueue(encoder.encode(`\n\n[Erreur : ${msg}]`));
          controller.close();
        }
      },
    });

    return new Response(stream, {
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "cache-control": "no-store",
        "x-accel-buffering": "no",
        "x-ai-mode": mode,
        ...(fileRefs.length > 0 ? { "x-ai-sources": encodeURIComponent(JSON.stringify({ included, skipped })) } : {}),
      },
    });
  } catch (err) {
    // Real cause surfaced instead of a generic "access denied": PERMISSION_DENIED means the
    // security rules refused (or firestore.rules was never deployed); 400/404 usually mean a
    // configuration issue (project id, database); anything else is logged for the deployment.
    if (err instanceof FirestoreApiError) {
      console.error(`[ai/generate] Firestore REST ${err.status} — ${err.detail || "no detail"}`);
      if (err.status === 403) {
        return jsonError(
          `Accès refusé par les règles Firestore (${err.detail || "PERMISSION_DENIED"}). Vérifiez que firestore.rules est déployé et que votre compte est actif.`,
          403
        );
      }
      if (err.status === 401) return jsonError("Session expirée ou jeton invalide — reconnectez-vous.", 401);
      return jsonError(`Erreur Firestore (${err.status})${err.detail ? ` : ${err.detail}` : ""}. Vérifiez la configuration Firebase côté serveur.`, 400);
    }
    const msg = err instanceof Error ? err.message : "";
    if (msg.startsWith("firestore_")) return jsonError("Accès aux données refusé.", 403);
    return jsonError("Erreur de génération.", 500);
  }
}
