import { NextResponse } from "next/server";
import { verifyUser } from "@/server/auth";
import { decryptForUser } from "@/server/crypto";
import { fsGet } from "@/server/firestore";
import { rateLimit } from "@/server/ratelimit";
import { testConnection, type AiCredential } from "@/server/ai";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const user = await verifyUser(req);
  if (!user) return NextResponse.json({ error: "Non authentifié." }, { status: 401 });
  if (!rateLimit(`test:${user.uid}`, 5, 15 * 60_000)) {
    return NextResponse.json({ error: "Trop de tests. Réessayez dans quelques minutes." }, { status: 429 });
  }
  const token = (req.headers.get("authorization") ?? "").slice(7).trim();
  try {
    const doc = await fsGet(`apiCredentials/${user.uid}`, token);
    if (!doc || typeof doc.ciphertext !== "string") {
      return NextResponse.json({ ok: false, error: "Aucune clé configurée. Enregistrez vos réglages d'abord." });
    }
    const cred: AiCredential = {
      provider: String(doc.provider ?? ""),
      baseUrl: String(doc.baseUrl ?? ""),
      model: String(doc.model ?? ""),
      apiKey: decryptForUser(user.uid, {
        ciphertext: String(doc.ciphertext),
        iv: String(doc.iv ?? ""),
        tag: String(doc.tag ?? ""),
      }),
    };
    const result = await testConnection(cred);
    // never include the key or any credential material in the response
    return NextResponse.json(result);
  } catch {
    return NextResponse.json({ ok: false, error: "Test impossible (erreur interne)." }, { status: 500 });
  }
}
