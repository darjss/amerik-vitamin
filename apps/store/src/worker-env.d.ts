declare namespace Cloudflare {
  interface Env {
    API?: Fetcher;
    API_PUBLIC_URL?: string;
    API_URL?: string;
    STORE_CACHE_PURGE_SECRET?: string;
  }
}
