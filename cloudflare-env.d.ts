interface ImportMetaEnv {
  readonly VITE_SITE_URL?: string;
}

declare namespace Cloudflare {
  interface Env {
    TRUST_SITES_AUTH?: string;
    FREE_PROOFS?: string;
    OWNER_KEY_HASH?: string;
    OWNER_LOGIN_LIMIT?: RateLimit;
    LATE_PARKING_GRANT?: string;
    ADMIN_EMAIL?: string;
    PAYMENT_KEY?: string;
    MAIL_KEY?: string;
    FIREBASE_WEB_KEY?: string;
    FIREBASE_PROJECT_ID?: string;
    MAIL_PILOT_ENABLED?: string;
    MAIL_PILOT_FORMAT?: 'code' | 'link';
    MAIL_PILOT_RECIPIENTS?: string;
    FIREBASE_ACCESS_TOKEN?: string;
    FIREBASE_MAIL_SERVICE?: string;
    SCHOOL_MAIL_MODE?: string;
    TURNSTILE_SITE_KEY?: string;
    TURNSTILE_SECRET_KEY?: string;
    RESEND_API_KEY?: string;
    RESEND_WEBHOOK_SECRET?: string;
    DB?: D1Database;
    PRACTICE_DB?: D1Database;
    BUCKET?: R2Bucket;
  }
}
