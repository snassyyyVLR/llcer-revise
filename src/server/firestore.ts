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
  bytesValue?: string; // base64
};

type FsDoc = { name: string; fields?: Record<string, FsValue> };

/** Firestore REST failure carrying the status code and Google's own error detail (status string + message). */
export class FirestoreApiError extends Error {
  status: number;
  detail: string;
  constructor(kind: string, status: number, detail: string) {
    super(`${kind}_${status}${detail ? ` — ${detail}` : ""}`);
    this.name = "FirestoreApiError";
    this.status = status;
    this.detail = detail;
  }
}

/** Extracts Google's structured error body (e.g. "PERMISSION_DENIED : Missing or insufficient permissions.").
 * Unary methods answer {"error":{...}} while streaming methods (batchGet) answer [{"error":{...}}, …] —
 * both shapes carry the same error object, so handle them uniformly. */
async function googleErrorDetail(res: Response): Promise<string> {
  try {
    const j = (await res.json()) as
      | { error?: { message?: string; status?: string } }
      | Array<{ error?: { message?: string; status?: string } }>;
    const errors = Array.isArray(j) ? j.map((item) => item.error) : [j.error];
    const parts: string[] = [];
    for (const e of errors) {
      if (!e) continue;
      for (const p of [e.status, e.message]) {
        if (p && !parts.includes(p)) parts.push(p);
      }
    }
    return parts.join(" : ").slice(0, 300);
  } catch {
    return "";
  }
}

/** Parses a JSON-stream body: consecutive JSON values separated by whitespace/newlines.
 * Used by streaming endpoints (documents:batchGet) whose body is NOT a single JSON value. */
function parseJsonStream<T>(text: string): T[] {
  const out: T[] = [];
  let depth = 0;
  let start = -1;
  let inStr = false;
  let esc = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (start === -1) {
      if (c === "{" || c === "[") {
        start = i;
        depth = 1;
        inStr = false;
        esc = false;
      }
      continue;
    }
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === "{" || c === "[") depth++;
    else if (c === "}" || c === "]") {
      depth--;
      if (depth === 0) {
        try {
          out.push(JSON.parse(text.slice(start, i + 1)) as T);
        } catch {
          // skip a malformed fragment rather than losing the whole batch
        }
        start = -1;
      }
    }
  }
  return out;
}

function fromFs(fields: Record<string, FsValue> = {}): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    if ("stringValue" in v) out[k] = v.stringValue;
    else if ("integerValue" in v) out[k] = Number(v.integerValue);
    else if ("doubleValue" in v) out[k] = v.doubleValue;
    else if ("booleanValue" in v) out[k] = v.booleanValue;
    else if ("nullValue" in v) out[k] = null;
    else if ("bytesValue" in v) out[k] = Buffer.from(v.bytesValue ?? "", "base64");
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
  if (!res.ok) throw new FirestoreApiError("firestore_get_failed", res.status, await googleErrorDetail(res));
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
  if (!res.ok) throw new FirestoreApiError("firestore_patch_failed", res.status, await googleErrorDetail(res));
}

export async function fsDelete(path: string, token: string): Promise<void> {
  const res = await fetch(`${BASE}/${path}`, { method: "DELETE", headers: authHeaders(token) });
  if (!res.ok && res.status !== 404) throw new FirestoreApiError("firestore_delete_failed", res.status, await googleErrorDetail(res));
}

export interface FetchedLesson {
  id: string;
  title: string;
  bodyMd: string;
}

export async function fsBatchGetLessons(ids: string[], token: string): Promise<FetchedLesson[]> {
  if (ids.length === 0) return [];
  // batchGet requires RELATIVE resource names (projects/{p}/databases/{d}/documents/{path}).
  // Full URLs (https://firestore.googleapis.com/...) are rejected with 400 INVALID_ARGUMENT.
  const documents = ids.map((id) => `projects/${PROJECT_ID}/databases/(default)/documents/lessons/${id}`);
  const res = await fetch(`${BASE}:batchGet`, {
    method: "POST",
    headers: authHeaders(token),
    body: JSON.stringify({ documents }),
  });
  if (!res.ok) throw new FirestoreApiError("firestore_batchget_failed", res.status, await googleErrorDetail(res));
  // The response is a stream of JSON objects (one per document), not a single JSON value.
  const out: FetchedLesson[] = [];
  for (const item of parseJsonStream<{ found?: FsDoc; missing?: string }>(await res.text())) {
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

export interface FetchedAttachmentFile {
  nom: string;
  mime: string;
  buffer: Buffer;
}

/** Reassembles a lesson attachment (ordered Firestore chunk docs) into a Buffer, under the caller's token. */
export async function fsFetchAttachmentFile(lessonId: string, attachmentId: string, token: string): Promise<FetchedAttachmentFile | null> {
  const meta = await fsGet(`lessons/${lessonId}/attachments/${attachmentId}`, token);
  if (!meta || typeof meta.nom !== "string") return null;

  // No orderBy param here: documents.list is paginated and chunks are re-ordered by their
  // `i` field below, so a query-param mistake cannot turn into a 400 for the whole request.
  const parts: Buffer[] = [];
  let pageToken: string | undefined;
  do {
    const url = `${BASE}/lessons/${lessonId}/attachments/${attachmentId}/chunks?pageSize=100${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`;
    const res = await fetch(url, { headers: authHeaders(token), cache: "no-store" });
    if (!res.ok) throw new FirestoreApiError("firestore_list_failed", res.status, await googleErrorDetail(res));
    const data = (await res.json()) as { documents?: Array<{ fields?: Record<string, FsValue> }>; nextPageToken?: string };
    for (const d of data.documents ?? []) {
      const f = fromFs(d.fields ?? {});
      const idx = typeof f.i === "number" ? f.i : parts.length;
      parts[idx] = Buffer.isBuffer(f.data) ? f.data : Buffer.alloc(0);
    }
    pageToken = data.nextPageToken;
  } while (pageToken);

  const expected = typeof meta.chunks === "number" ? meta.chunks : parts.length;
  if (parts.length === 0 || parts.length !== expected || parts.some((p) => p === undefined || p.length === 0)) return null;
  return {
    nom: meta.nom,
    mime: typeof meta.mime === "string" ? meta.mime : "",
    buffer: Buffer.concat(parts),
  };
}
