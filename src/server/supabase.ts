function credentials() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key)
    throw new Error("Supabase server configuration is missing.");
  return { url: url.replace(/\/$/, ""), key };
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const { url, key } = credentials();
  const response = await fetch(`${url}${path}`, {
    ...init,
    headers: {
      apikey: key,
      authorization: `Bearer ${key}`,
      ...(init.body instanceof Uint8Array
        ? {}
        : { "content-type": "application/json" }),
      ...(init.headers ?? {}),
    },
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(`Supabase request failed (${response.status}).`);
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export async function insertRow<T>(
  table: string,
  value: Record<string, unknown>,
): Promise<T> {
  const rows = await request<T[]>(`/rest/v1/${table}`, {
    method: "POST",
    headers: { prefer: "return=representation" },
    body: JSON.stringify(value),
  });
  if (!rows[0])
    throw new Error(`Supabase did not return the new ${table} row.`);
  return rows[0];
}

export async function upsertRow<T>(
  table: string,
  value: Record<string, unknown>,
  conflict: string,
): Promise<T> {
  const rows = await request<T[]>(`/rest/v1/${table}?on_conflict=${conflict}`, {
    method: "POST",
    headers: { prefer: "resolution=merge-duplicates,return=representation" },
    body: JSON.stringify(value),
  });
  if (!rows[0]) throw new Error(`Supabase did not return the ${table} row.`);
  return rows[0];
}

export async function updateRows<T>(
  table: string,
  query: string,
  value: Record<string, unknown>,
): Promise<T[]> {
  return request<T[]>(`/rest/v1/${table}?${query}`, {
    method: "PATCH",
    headers: { prefer: "return=representation" },
    body: JSON.stringify(value),
  });
}

export async function selectRows<T>(
  table: string,
  query: string,
): Promise<T[]> {
  return request<T[]>(`/rest/v1/${table}?${query}`);
}

export async function callRpc<T>(
  functionName: string,
  parameters: Record<string, unknown>,
): Promise<T> {
  return request<T>(`/rest/v1/rpc/${functionName}`, {
    method: "POST",
    body: JSON.stringify(parameters),
  });
}

export async function uploadPrivateObject(
  bucket: string,
  path: string,
  bytes: Uint8Array,
  contentType: string,
): Promise<void> {
  await request(`/storage/v1/object/${bucket}/${path}`, {
    method: "POST",
    headers: {
      "content-type": contentType,
      "x-upsert": "true",
    },
    body: bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength,
    ) as ArrayBuffer,
  });
}

export async function createSignedObjectUrl(
  bucket: string,
  path: string,
  expiresIn = 600,
): Promise<string> {
  const { url } = credentials();
  const result = await request<{ signedURL: string }>(
    `/storage/v1/object/sign/${bucket}/${path}`,
    { method: "POST", body: JSON.stringify({ expiresIn }) },
  );
  return `${url}/storage/v1${result.signedURL}`;
}
