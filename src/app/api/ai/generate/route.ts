import { NextResponse } from "next/server";
import { verifyUser } from "@/server/auth";
import { decryptForUser } from "@/server/crypto";
import { fsBatchGetLessons, fsFetchAttachmentFile, fsGet, fsGetSettings, FirestoreApiError } from "@/server/firestore";
import { extractAttachmentText } from "@/server/extract";
import { rateLimit } from "@/server/ratelimit";
import { missingCredentialError, promptFor, streamGeneration, type AiCredential, type SourceFile } from "@/server/ai";

export const runtime = "nodejs";
export const maxDuration = 120;

interface GenerateBody {
  refs?: string[];
  files?: string[]; // "lessonId/attachmentId"
  template?: string;
  instructions?: string;
  customPrompt?: string;
}

const FILE_REF_RE = /^[A-Za-z0-9_-]{1,64}\/[A-Za-z0-9_-]{1,64}$/;

function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export async function POST(req: Request) {
  const user = await verifyUser(req);
  if (!user) return jsonError("Non authentifié.", 401);
  if (!rateLimit(`gen:${user.uid}`, 10, 60 * 60_000)) {
    return jsonError("Limite atteinte (10 générations par heure). Réessayez plus tard.", 429);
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

  try {
    // Feature toggle
    const settings = await fsGetSettings(token);
    if (settings && settings.aiEnabled === false) {
      return jsonError("La génération de fiches est désactivée par l'administrateur.", 403);
    }

    // Credentials (encrypted at rest, decrypted in memory only)
    const credDoc = await fsGet(`apiCredentials/${user.uid}`, token);
    if (!credDoc || typeof credDoc.ciphertext !== "string") {
      return jsonError(missingCredentialError(), 400);
    }
    const cred: AiCredential = {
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

    // Stream text deltas to the client
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        try {
          await streamGeneration(
            cred,
            system,
            userPrompt,
            (delta) => controller.enqueue(encoder.encode(delta)),
            req.signal
          );
          controller.close();
        } catch (err) {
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
