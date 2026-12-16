import { NextResponse } from "next/server";
import { verifyUser } from "@/server/auth";
import { decryptForUser } from "@/server/crypto";
import { fsBatchGetLessons, fsGet, fsGetSettings } from "@/server/firestore";
import { rateLimit } from "@/server/ratelimit";
import { missingCredentialError, promptFor, streamGeneration, type AiCredential } from "@/server/ai";

export const runtime = "nodejs";
export const maxDuration = 120;

interface GenerateBody {
  refs?: string[];
  template?: string;
  instructions?: string;
  customPrompt?: string;
}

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
  if (refs.length === 0) return jsonError("Sélectionnez au moins une leçon source.", 400);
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
    if (lessons.length === 0) return jsonError("Leçons sources introuvables.", 404);

    const { system, user: userPrompt } = promptFor(template, instructions, customPrompt, lessons);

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
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg.startsWith("firestore_")) return jsonError("Accès aux données refusé.", 403);
    return jsonError("Erreur de génération.", 500);
  }
}
