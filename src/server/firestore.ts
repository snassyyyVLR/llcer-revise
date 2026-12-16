// Firestore REST helpers used by API routes with the caller's own ID token,
// so security rules always apply.

const PROJECT_ID = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? "";
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents`;

type FsValue = {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  nullValue?: null;
  arrayValue?: { values?: FsValue[] };
  mapValue?: { fields?: Record<string, FsValue> };
  timestampValue?: string;
};

type FsDoc = { name: string; fields?: Record<string, FsValue> };

function fromFs(fields: Record<string, FsValue> = {}): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    if ("stringValue" in v) out[k] = v.stringValue;
    else if ("integerValue" in v) out[k] = Number(v.integerValue);
    else if ("doubleValue" in v) out[k] = v.doubleValue;
    else if ("booleanValue" in v) out[k] = v.booleanValue;
    else if ("nullValue" in v) out[k] = null;
    else if ("arrayValue" in v) out[k] = (v.arrayValue?.values ?? []).map((x) => fromFs({ v: x }).v);
    else if ("mapValue" in v) out[k] = fromFs(v.mapValue?.fields ?? {});
    else if ("timestampValue" in v) out[k] = v.timestampValue;
  }
  return out;
}

function toFs(value: unknown): FsValue {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "boolean") return { booleanValue: value };
  if (Number.isInteger(value)) return { integerValue: String(value) };
  if (typeof value === "number") return { doubleValue: value };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(toFs) } };
  if (typeof value === "object") {
    const fields: Record<string, FsValue> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) fields[k] = toFs(v);
    return { mapValue: { fields } };
  }
  return { nullValue: null };
}

function authHeaders(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}`, "content-type": "application/json" };
}

export async function fsGet(path: string, token: string): Promise<Record<string, unknown> | null> {
  const res = await fetch(`${BASE}/${path}`, { headers: authHeaders(token), cache: "no-store" });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`firestore_get_failed_${res.status}`);
  const doc = (await res.json()) as FsDoc;
  return fromFs(doc.fields);
}

export async function fsPatch(path: string, data: Record<string, unknown>, token: string): Promise<void> {
  const fields: Record<string, FsValue> = {};
  for (const [k, v] of Object.entries(data)) fields[k] = toFs(v);
  const res = await fetch(`${BASE}/${path}`, {
    method: "PATCH",
    headers: authHeaders(token),
    body: JSON.stringify({ fields }),
  });
  if (!res.ok) throw new Error(`firestore_patch_failed_${res.status}`);
}

export async function fsDelete(path: string, token: string): Promise<void> {
  const res = await fetch(`${BASE}/${path}`, { method: "DELETE", headers: authHeaders(token) });
  if (!res.ok && res.status !== 404) throw new Error(`firestore_delete_failed_${res.status}`);
}

export interface FetchedLesson {
  id: string;
  title: string;
  bodyMd: string;
}

export async function fsBatchGetLessons(ids: string[], token: string): Promise<FetchedLesson[]> {
  if (ids.length === 0) return [];
  const documents = ids.map((id) => `${BASE}/lessons/${id}`);
  const res = await fetch(`${BASE}:batchGet`, {
    method: "POST",
    headers: authHeaders(token),
    body: JSON.stringify({ documents }),
  });
  if (!res.ok) throw new Error(`firestore_batchget_failed_${res.status}`);
  const data = (await res.json()) as Array<{ found?: FsDoc; missing?: string }>;
  const out: FetchedLesson[] = [];
  for (const item of data) {
    if (!item.found) continue;
    const f = fromFs(item.found.fields);
    out.push({
      id: item.found.name.split("/").pop() ?? "",
      title: typeof f.title === "string" ? f.title : "Sans titre",
      bodyMd: typeof f.bodyMd === "string" ? f.bodyMd : "",
    });
  }
  return out;
}

export async function fsGetSettings(token: string): Promise<Record<string, unknown> | null> {
  try {
    return await fsGet("settings/public", token);
  } catch {
    return null;
  }
}
