export type AuthTokens = {
  access_token: string
  refresh_token: string | null
  token_type: string
}

export type UserProfile = {
  id: string
  name: string
  email: string
  role: string
  department_id: number | null
}

type ApiMessage = {
  message: string
}

type StoredTokens = {
  accessToken: string | null
  refreshToken: string | null
}

const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL?.trim() ||
  'http://127.0.0.1:8000/api/v1'
).replace(/\/+$/, '')

const ACCESS_TOKEN_KEY = 'civicfix_access_token'
const REFRESH_TOKEN_KEY = 'civicfix_refresh_token'
let refreshAccessTokenPromise: Promise<string> | null = null

export class ApiError extends Error {
  readonly status: number

  constructor(
    message: string,
    status: number,
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

async function request<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers)
  headers.set('Accept', 'application/json')
  if (options.body && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json')
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
  })

  let responseBody: unknown
  try {
    responseBody = await response.json()
  } catch {
    if (response.ok) throw new Error('The API returned an invalid response.')
    responseBody = null
  }

  if (!response.ok) {
    const body = responseBody as { detail?: unknown } | null
    const detail = body?.detail
    const message = typeof detail === 'string'
      ? detail
      : Array.isArray(detail)
        ? detail.map((item) => {
          if (typeof item === 'object' && item !== null && 'msg' in item) {
            return String(item.msg)
          }
          return ''
        }).filter(Boolean).join(' ')
        : `Request failed (${response.status}).`
    throw new ApiError(message, response.status)
  }

  return responseBody as T
}

export function getStoredTokens(): StoredTokens {
  try {
    return {
      accessToken: window.sessionStorage.getItem(ACCESS_TOKEN_KEY),
      refreshToken: window.sessionStorage.getItem(REFRESH_TOKEN_KEY),
    }
  } catch (error) {
    console.warn('Could not read the CivicFix session.', error)
    return { accessToken: null, refreshToken: null }
  }
}

export function storeTokens(tokens: AuthTokens): void {
  window.sessionStorage.setItem(ACCESS_TOKEN_KEY, tokens.access_token)
  if (tokens.refresh_token) {
    window.sessionStorage.setItem(REFRESH_TOKEN_KEY, tokens.refresh_token)
  } else {
    window.sessionStorage.removeItem(REFRESH_TOKEN_KEY)
  }
}

export function clearStoredTokens(): void {
  try {
    window.sessionStorage.removeItem(ACCESS_TOKEN_KEY)
    window.sessionStorage.removeItem(REFRESH_TOKEN_KEY)
  } catch (error) {
    console.warn('Could not clear the CivicFix session from this browser.', error)
  }
}

export function login(email: string, password: string): Promise<AuthTokens> {
  return request<AuthTokens>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  })
}

export function register(
  name: string,
  email: string,
  password: string,
): Promise<ApiMessage> {
  return request<ApiMessage>('/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name, email, password }),
  })
}

export function getCurrentUser(accessToken: string): Promise<UserProfile> {
  return request<UserProfile>('/auth/me', {
    headers: { Authorization: `Bearer ${accessToken}` },
  })
}

export function refreshTokens(refreshToken: string): Promise<AuthTokens> {
  return request<AuthTokens>('/auth/refresh', {
    method: 'POST',
    body: JSON.stringify({ refresh_token: refreshToken }),
  })
}

async function refreshStoredAccessToken(): Promise<string> {
  const { refreshToken } = getStoredTokens()
  if (!refreshToken) {
    clearStoredTokens()
    throw new ApiError('Your session has expired. Please sign in again.', 401)
  }

  try {
    const refreshed = await refreshTokens(refreshToken)
    storeTokens(refreshed)
    return refreshed.access_token
  } catch (error) {
    if (error instanceof ApiError && (error.status === 400 || error.status === 401)) {
      clearStoredTokens()
    }
    throw error
  }
}

function getRefreshedAccessToken(): Promise<string> {
  if (!refreshAccessTokenPromise) {
    refreshAccessTokenPromise = refreshStoredAccessToken().finally(() => {
      refreshAccessTokenPromise = null
    })
  }
  return refreshAccessTokenPromise
}

export async function authenticatedRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  let { accessToken } = getStoredTokens()
  if (!accessToken) accessToken = await getRefreshedAccessToken()

  const requestWithToken = (token: string) => {
    const headers = new Headers(options.headers)
    headers.set('Authorization', `Bearer ${token}`)
    return request<T>(path, { ...options, headers })
  }

  const rejectedAccessToken = accessToken
  try {
    return await requestWithToken(accessToken)
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) throw error
  }

  const latestAccessToken = getStoredTokens().accessToken
  accessToken = latestAccessToken && latestAccessToken !== rejectedAccessToken
    ? latestAccessToken
    : await getRefreshedAccessToken()
  try {
    return await requestWithToken(accessToken)
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) clearStoredTokens()
    throw error
  }
}

export async function restoreSessionProfile(): Promise<UserProfile | null> {
  const stored = getStoredTokens()
  if (!stored.accessToken && !stored.refreshToken) return null
  return authenticatedRequest<UserProfile>('/auth/me')
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message
  return 'Something went wrong. Please try again.'
}
