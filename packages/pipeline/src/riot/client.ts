/**
 * Minimal Riot API client: API key header, app rate limiting, 429/5xx retries.
 *
 * Rate limits start at the development-key defaults (20 / 1 s and 100 / 120 s) and switch
 * to whatever the API reports in the X-App-Rate-Limit header, so a personal or production
 * key speeds up automatically.
 */

export type FetchLike = (url: string, init: { headers: Record<string, string> }) => Promise<{
  status: number;
  headers: { get(name: string): string | null };
  json(): Promise<unknown>;
  text(): Promise<string>;
}>;

export interface Window {
  limit: number;
  seconds: number;
}

/** "20:1,100:120" → [{limit 20, seconds 1}, {limit 100, seconds 120}] */
export function parseRateLimit(header: string | null | undefined): Window[] {
  if (!header) return [];
  return header
    .split(",")
    .map((part) => part.trim().split(":").map(Number))
    .filter(([l, s]) => Number.isFinite(l) && Number.isFinite(s) && l! > 0 && s! > 0)
    .map(([limit, seconds]) => ({ limit: limit!, seconds: seconds! }));
}

export const DEV_KEY_LIMITS: Window[] = [
  { limit: 20, seconds: 1 },
  { limit: 100, seconds: 120 },
];

/** Sliding-window limiter over several windows at once. Clock and sleep are injectable for tests. */
export class RateLimiter {
  private stamps: number[] = [];
  constructor(
    private windows: Window[],
    private now: () => number = Date.now,
    private sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
    /** stay this fraction under each limit, to leave room for clock skew */
    private safety = 0.9,
  ) {}

  setWindows(w: Window[]) {
    if (w.length) this.windows = w;
  }

  /** ms to wait before the next request is allowed (0 = go now). */
  waitTime(): number {
    const t = this.now();
    let wait = 0;
    for (const w of this.windows) {
      const span = w.seconds * 1000;
      const cap = Math.max(1, Math.floor(w.limit * this.safety));
      const inWindow = this.stamps.filter((s) => s > t - span);
      if (inWindow.length >= cap) wait = Math.max(wait, inWindow[inWindow.length - cap]! + span - t + 5);
    }
    return wait;
  }

  async take() {
    for (let w = this.waitTime(); w > 0; w = this.waitTime()) await this.sleep(w);
    const t = this.now();
    this.stamps.push(t);
    const longest = Math.max(...this.windows.map((w) => w.seconds * 1000));
    while (this.stamps.length && this.stamps[0]! <= t - longest) this.stamps.shift();
  }

  /** Back off after a 429: block everything for `ms`. */
  async pause(ms: number) {
    await this.sleep(ms);
  }
}

export class RiotKeyError extends Error {}

export class RiotClient {
  readonly limiter: RateLimiter;
  requests = 0;

  constructor(
    private apiKey: string,
    private fetchImpl: FetchLike = fetch as unknown as FetchLike,
    limiter?: RateLimiter,
    private log: (msg: string) => void = console.log,
  ) {
    if (!apiKey) throw new RiotKeyError("RIOT_API_KEY is not set. Put it in .env at the repo root (see .env.example).");
    this.limiter = limiter ?? new RateLimiter(DEV_KEY_LIMITS);
  }

  /** GET https://{host}.api.riotgames.com{path}. Returns null on 404. */
  async get<T>(host: string, path: string, attempt = 0): Promise<T | null> {
    await this.limiter.take();
    this.requests++;
    const url = `https://${host}.api.riotgames.com${path}`;
    let res: Awaited<ReturnType<FetchLike>>;
    try {
      res = await this.fetchImpl(url, { headers: { "X-Riot-Token": this.apiKey } });
    } catch (e) {
      if (attempt >= 4) throw e;
      this.log(`  network error on ${path}, retrying (${(e as Error).message})`);
      await this.limiter.pause(2000 * 2 ** attempt);
      return this.get(host, path, attempt + 1);
    }

    this.limiter.setWindows(parseRateLimit(res.headers.get("x-app-rate-limit")));

    if (res.status === 200) return (await res.json()) as T;
    if (res.status === 404) return null;
    if (res.status === 401 || res.status === 403) {
      throw new RiotKeyError(
        `Riot API rejected the key (${res.status}). Development keys expire every 24 hours: ` +
          "regenerate it at developer.riotgames.com and update RIOT_API_KEY in .env.",
      );
    }
    if ((res.status === 429 || res.status >= 500) && attempt < 5) {
      const retryAfter = Number(res.headers.get("retry-after"));
      const ms = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 1000 * 2 ** attempt;
      const kind = res.headers.get("x-rate-limit-type") ?? "server";
      this.log(`  ${res.status} (${kind}) on ${path}, waiting ${(ms / 1000).toFixed(0)}s`);
      await this.limiter.pause(ms);
      return this.get(host, path, attempt + 1);
    }
    throw new Error(`Riot API ${res.status} on ${path}: ${(await res.text()).slice(0, 200)}`);
  }
}
