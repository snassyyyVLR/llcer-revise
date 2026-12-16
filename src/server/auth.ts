import { fsGet } from "./firestore";

const WEB_KEY = process.env.NEXT_PUBLIC_FIREBASE_API_KEY ?? "";

export interface VerifiedUser {
  uid: string;
  email: string;
}

/** Verifies a Firebase ID token via the Identity Platform REST API and checks account status. */
export async function verifyUser(req: Request): Promise<VerifiedUser | null> {
  const header = req.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token || !WEB_KEY) return null;
  try {
    const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${WEB_KEY}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ idToken: token }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { users?: Array<{ localId?: string; email?: string }> };
    const u = data.users?.[0];
    if (!u?.localId) return null;
    try {
      const doc = await fsGet(`users/${u.localId}`, token);
      const status = doc?.status;
      if (typeof status === "string" && status !== "active") return null;
    } catch {
      // unreadable user doc: still authenticated, rules will guard data access
    }
    return { uid: u.localId, email: u.email ?? "" };
  } catch {
    return null;
  }
}
