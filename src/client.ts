/**
 * Minimal HTTP client for the postale.io REST API.
 *
 * Authentication: HTTP Basic, with the API key as the username and an
 * empty password (as documented at https://postale.io/api/doc).
 */

export interface PostaleClientOptions {
  apiKey: string;
  baseUrl?: string;
  timeoutMs?: number;
}

export class PostaleApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly statusText: string,
    public readonly body: string,
    public readonly method: string,
    public readonly path: string,
  ) {
    super(`postale.io API error ${status} ${statusText} on ${method} ${path}: ${body || "(empty body)"}`);
    this.name = "PostaleApiError";
  }
}

export class PostaleClient {
  private readonly baseUrl: string;
  private readonly authHeader: string;
  private readonly timeoutMs: number;

  constructor(options: PostaleClientOptions) {
    this.baseUrl = (options.baseUrl ?? "https://postale.io").replace(/\/+$/, "");
    this.authHeader = "Basic " + Buffer.from(`${options.apiKey}:`).toString("base64");
    this.timeoutMs = options.timeoutMs ?? 30_000;
  }

  /**
   * Perform a request against the API. Returns the parsed JSON body, or
   * `null` for empty (204) responses. Throws PostaleApiError on non-2xx.
   */
  async request(
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    path: string,
    options: { query?: Record<string, string | number | undefined>; body?: unknown } = {},
  ): Promise<unknown> {
    const url = new URL(this.baseUrl + path);
    for (const [key, value] of Object.entries(options.query ?? {})) {
      if (value !== undefined && value !== null && value !== "") {
        url.searchParams.set(key, String(value));
      }
    }

    const headers: Record<string, string> = {
      Authorization: this.authHeader,
      Accept: "application/json",
    };
    let body: string | undefined;
    if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(options.body);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let response: Response;
    try {
      response = await fetch(url, { method, headers, body, signal: controller.signal });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`Network error calling ${method} ${path}: ${reason}`);
    } finally {
      clearTimeout(timer);
    }

    const text = await response.text();
    if (!response.ok) {
      throw new PostaleApiError(response.status, response.statusText, text, method, path);
    }
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }
}
