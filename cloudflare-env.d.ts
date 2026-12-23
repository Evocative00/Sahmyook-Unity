declare namespace Cloudflare {
  interface Env {
    TRUST_SITES_AUTH?: string;
    ADMIN_EMAIL?: string;
    PAYMENT_KEY?: string;
    MAIL_KEY?: string;
    FIREBASE_WEB_KEY?: string;
    FIREBASE_PROJECT_ID?: string;
    DB?: D1Database;
    BUCKET?: R2Bucket;
  }
}
