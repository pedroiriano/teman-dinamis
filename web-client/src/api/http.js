export class ApiError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function request(base, path, options) {
  const response = await fetch(base + path, options);
  if (response.status === 204) return null;
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(response.status, body?.error ?? 'Layanan sementara tidak tersedia.', body?.code);
  }
  return body;
}

export function iam(path, options) {
  return request('/api/iam', path, options);
}
