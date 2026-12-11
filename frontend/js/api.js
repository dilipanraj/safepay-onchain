/** Small REST client for the SafePay FastAPI service. It stores no credentials. */

const DEFAULT_API_BASE_URL = "http://127.0.0.1:8000";

export class ApiError extends Error {
  constructor(message, { status, detail, body } = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status ?? null;
    this.detail = detail ?? null;
    this.body = body ?? null;
  }
}

function normalizeBaseUrl(value) {
  return String(value).replace(/\/+$/, "");
}

export function createApiClient({
  baseUrl = globalThis.SAFEPAY_API_BASE_URL || DEFAULT_API_BASE_URL,
  fetchImpl = globalThis.fetch?.bind(globalThis),
} = {}) {
  if (typeof fetchImpl !== "function") {
    throw new Error("Fetch is unavailable in this environment.");
  }

  const apiBaseUrl = normalizeBaseUrl(baseUrl);

  async function request(path, { method = "GET", body, signal } = {}) {
    const response = await fetchImpl(`${apiBaseUrl}${path}`, {
      method,
      signal,
      headers: body === undefined ? {} : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

    const responseText = await response.text();
    let data = null;
    if (responseText) {
      try {
        data = JSON.parse(responseText);
      } catch {
        data = responseText;
      }
    }

    if (!response.ok) {
      const detail = data && typeof data === "object" ? data.detail : data;
      const message = typeof detail === "string"
        ? detail
        : `SafePay API request failed with status ${response.status}.`;
      throw new ApiError(message, { status: response.status, detail, body: data });
    }
    return data;
  }

  const walletPath = (walletAddress) => encodeURIComponent(walletAddress);

  return Object.freeze({
    baseUrl: apiBaseUrl,
    request,
    health: (options) => request("/api/health", options),
    analyzeRisk: (input, options) => request("/api/risk/analyze", { ...options, method: "POST", body: input }),
    createUser: (input, options) => request("/api/users", { ...options, method: "POST", body: input }),
    getUser: (walletAddress, options) => request(`/api/users/${walletPath(walletAddress)}`, options),
    lookupUsers: (query, options) => request(`/api/users/lookup?query=${encodeURIComponent(query)}`, options),
    updateUserSettings: (walletAddress, input, options) => request(
      `/api/users/${walletPath(walletAddress)}/settings`, { ...options, method: "PUT", body: input },
    ),
    getUserSettings: (walletAddress, options) => request(`/api/users/${walletPath(walletAddress)}/settings`, options),
    addGuardian: (input, options) => request("/api/guardians", { ...options, method: "POST", body: input }),
    getGuardians: (walletAddress, options) => request(`/api/guardians/${walletPath(walletAddress)}`, options),
    requestGuardianApproval: (input, options) => request(
      "/api/guardians/approve", { ...options, method: "POST", body: input },
    ),
    recordTransaction: (input, options) => request("/api/transactions", { ...options, method: "POST", body: input }),
    recordEscrow: (input, options) => request("/api/escrows", { ...options, method: "POST", body: input }),
    getEscrows: (walletAddress, options) => request(`/api/escrows?wallet_address=${walletPath(walletAddress)}`, options),
    getTransactions: (walletAddress, options) => request(`/api/transactions/${walletPath(walletAddress)}`, options),
    updateTransaction: (transactionId, input, options) => request(`/api/transactions/${transactionId}`, { ...options, method: "PUT", body: input }),
    getSecurityStatus: (walletAddress, options) => request(
      `/api/security/status/${walletPath(walletAddress)}`, options,
    ),
  });
}

const defaultClient = createApiClient();

export const health = (...args) => defaultClient.health(...args);
export const analyzeRisk = (...args) => defaultClient.analyzeRisk(...args);
export const createUser = (...args) => defaultClient.createUser(...args);
export const getUser = (...args) => defaultClient.getUser(...args);
export const lookupUsers = (...args) => defaultClient.lookupUsers(...args);
export const updateUserSettings = (...args) => defaultClient.updateUserSettings(...args);
export const getUserSettings = (...args) => defaultClient.getUserSettings(...args);
export const addGuardian = (...args) => defaultClient.addGuardian(...args);
export const getGuardians = (...args) => defaultClient.getGuardians(...args);
export const requestGuardianApproval = (...args) => defaultClient.requestGuardianApproval(...args);
export const recordTransaction = (...args) => defaultClient.recordTransaction(...args);
export const recordEscrow = (...args) => defaultClient.recordEscrow(...args);
export const getEscrows = (...args) => defaultClient.getEscrows(...args);
export const getTransactions = (...args) => defaultClient.getTransactions(...args);
export const updateTransaction = (...args) => defaultClient.updateTransaction(...args);
export const getSecurityStatus = (...args) => defaultClient.getSecurityStatus(...args);

export default defaultClient;
