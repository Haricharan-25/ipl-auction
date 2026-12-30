const rawApiBase = (
  import.meta.env.VITE_API_URL?.trim() ||
  import.meta.env.VITE_SERVER_URL?.trim() ||
  (import.meta.env.DEV ? 'http://localhost:5000' : '')
).replace(/\/+$/, '');

if (!rawApiBase && typeof window !== 'undefined') {
  console.error(
    '[API] Missing VITE_API_URL in production build! Set VITE_API_URL in Vercel to your Render backend URL.'
  );
}

export const API_BASE_URL = rawApiBase;
export const API_URL = API_BASE_URL;

export async function apiFetch(path, options = {}, accessToken = null) {
  const url = path.startsWith('http')
    ? path
    : `${API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`;
  const headers = {
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers || {})
  };

  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }

  const res = await fetch(url, {
    ...options,
    headers
  });

  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { error: text || `HTTP ${res.status}` };
  }

  if (!res.ok) {
    const err = new Error(data?.error || data?.message || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }

  return data;
}
