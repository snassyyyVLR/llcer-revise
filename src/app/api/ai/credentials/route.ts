import { NextResponse } from "next/server";
import { verifyUser } from "@/server/auth";
import { encryptForUser } from "@/server/crypto";
import { fsDelete, fsGet, fsPatch } from "@/server/firestore";
import { rateLimit } from "@/server/ratelimit";
import { providerPreset } from "@/lib/constants";

export const runtime = "nodejs";

/** Saves (upserts) the user's AI credentials, encrypted at rest. */
export async function PUT(req: Request) {
  const user = await verifyUser(req);
  if (!user) return NextResponse.json({ error: "Non authentifié." }, { status: 401 });
  if (!rateLimit(`cred:${user.uid}`, 10, 15 * 60_000)) {
    return NextResponse.json({ error: "Trop de tentatives. Réessayez dans quelques minutes." }, { status: 429 });
  }
  let body: { provider?: string; baseUrl?: string; model?: string; apiKey?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  }
  const provider = String(body.provider ?? "");
  const preset = providerPreset(provider);
  if (!preset) return NextResponse.json({ error: "Fournisseur inconnu." }, { status: 400 });

  const baseUrl = (preset.baseUrlEditable ? String(body.baseUrl ?? "").trim() : preset.baseUrl).replace(/\/+$/, "");
  const model = String(body.model ?? "").trim();
  const apiKey = String(body.apiKey ?? "").trim();

  if (preset.baseUrlEditable && !/^https?:\/\/.+/.test(baseUrl)) {
    return NextResponse.json({ error: "URL de base invalide (http(s)://…)." }, { status: 400 });
  }
  if (!model) return NextResponse.json({ error: "Nom du modèle requis." }, { status: 400 });

  const token = (req.headers.get("authorization") ?? "").slice(7).trim();
  let blob = { ciphertext: "", iv: "", tag: "" };
  let keyHint = "";
  if (apiKey) {
    if (apiKey.length < 8) return NextResponse.json({ error: "Clé API trop courte." }, { status: 400 });
    blob = encryptForUser(user.uid, apiKey);
    keyHint = `••••${apiKey.slice(-4)}`;
  } else {
    // keep the existing encrypted key, update config only
    const existing = await fsGet(`apiCredentials/${user.uid}`, token);
    if (!existing || typeof existing.ciphertext !== "string") {
      return NextResponse.json({ error: "Clé API requise." }, { status: 400 });
    }
    blob = {
      ciphertext: String(existing.ciphertext),
      iv: String(existing.iv ?? ""),
      tag: String(existing.tag ?? ""),
    };
    keyHint = String(existing.keyHint ?? "••••");
  }

  try {
    await fsPatch(`apiCredentials/${user.uid}`, {
      provider,
      baseUrl,
      model,
      keyHint,
      ciphertext: blob.ciphertext,
      iv: blob.iv,
      tag: blob.tag,
      updatedAt: Date.now(),
    }, token);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Enregistrement impossible." }, { status: 500 });
  }
}

/** Deletes the stored credentials. */
export async function DELETE(req: Request) {
  const user = await verifyUser(req);
  if (!user) return NextResponse.json({ error: "Non authentifié." }, { status: 401 });
  try {
    await fsDelete(`apiCredentials/${user.uid}`, (req.headers.get("authorization") ?? "").slice(7).trim());
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Suppression impossible." }, { status: 500 });
  }
}
