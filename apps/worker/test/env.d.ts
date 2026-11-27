declare namespace Cloudflare {
  interface Env {
    TEST_MIGRATIONS: import('cloudflare:test').D1Migration[];
    ADMIN_DEV_BYPASS?: string;
  }
}
