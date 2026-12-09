import type {
  ApiErrorResponse,
  AppErrorCode,
  MarketStatus,
  Portfolio,
  UpdateSettingsInput,
  UserSettings,
} from '@invest/shared';

const API_BASE_URL =
  (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://127.0.0.1:3001';

export class ApiClientError extends Error {
  public readonly code: AppErrorCode;
  public readonly status: number;

  constructor(code: AppErrorCode, status: number) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  if (!response.ok) {
    let code: AppErrorCode = 'ERR_INTERNAL_ERROR';
    try {
      const body = (await response.json()) as Partial<ApiErrorResponse>;
      if (body.code) {
        code = body.code;
      }
    } catch {
      // Ignore non-JSON error responses
    }
    throw new ApiClientError(code, response.status);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export const apiClient = {
  getMarketStatus: () => request<MarketStatus>('/api/market/status'),
  getSettings: () => request<UserSettings>('/api/settings'),
  updateSettings: (patch: UpdateSettingsInput) =>
    request<UserSettings>('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  getPortfolios: () => request<Portfolio[]>('/api/portfolios'),
};
