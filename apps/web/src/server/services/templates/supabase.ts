import "server-only";
import { SUPABASE_FILES } from "./supabase-files";
import type { TemplateDefinition } from "./types";

// Dokploy's Supabase template (Envoy API gateway on 8000, Postgres 17, local
// file storage), with every secret generated per install - see
// supabase-files.ts for its source. Differences from Dokploy:
// - the ../files/... mounts are turned into Swarm configs (files) and named
//   volumes (directories) by the agent at deploy time, never host paths;
// - the commented-out S3 lines say <VAR> instead of \${VAR}: Openploy
//   resolves variables in the raw text, comments included;
// - ANON_KEY/SERVICE_ROLE_KEY are signed here at deploy time with the
//   generated JWT_SECRET, valid for 10 years.
// Service names stay Dokploy's (auth, rest, storage, ...) because its Envoy
// config addresses them by those names.
export const supabaseTemplate: TemplateDefinition = {
  id: "supabase",
  exposedInnerService: "api-gw",
  exposedPort: 8000,
  files: SUPABASE_FILES,
  envVars: [
    { key: "SUPABASE_HOST", value: { type: "domainHost" } },
    { key: "SUPABASE_PUBLIC_URL", value: { type: "domainTemplate", value: "https://{host}" } },
    { key: "API_EXTERNAL_URL", value: { type: "domainTemplate", value: "https://{host}/auth/v1" } },

    { key: "POSTGRES_PASSWORD", value: { type: "generatedSecret", bytes: 16 } },
    { key: "JWT_SECRET", value: { type: "generatedSecret", bytes: 20 } },
    { key: "ANON_KEY", value: { type: "jwt", secretKey: "JWT_SECRET", payload: { role: "anon", iss: "supabase" }, expiresInYears: 10 } },
    { key: "SERVICE_ROLE_KEY", value: { type: "jwt", secretKey: "JWT_SECRET", payload: { role: "service_role", iss: "supabase" }, expiresInYears: 10 } },
    { key: "SUPABASE_PUBLISHABLE_KEY", value: { type: "generatedPattern", value: "sb_publishable_{hex:22}_{hex:8}" } },
    { key: "SUPABASE_SECRET_KEY", value: { type: "generatedPattern", value: "sb_secret_{hex:22}_{hex:8}" } },
    { key: "ANON_KEY_ASYMMETRIC", value: { type: "sameAs", key: "ANON_KEY" } },
    { key: "SERVICE_ROLE_KEY_ASYMMETRIC", value: { type: "sameAs", key: "SERVICE_ROLE_KEY" } },
    // Optional ES256 signing - leave both as-is to stay on HS256. See
    // https://supabase.com/docs/guides/self-hosting/self-hosted-auth-keys
    { key: "JWT_KEYS", value: { type: "fixed", value: "[]" } },
    { key: "JWT_JWKS", value: { type: "empty" } },
    { key: "DASHBOARD_USERNAME", value: { type: "fixed", value: "supabase" } },
    { key: "DASHBOARD_PASSWORD", value: { type: "generatedSecret", bytes: 12 } },
    { key: "SECRET_KEY_BASE", value: { type: "generatedSecret", bytes: 32 } },
    { key: "VAULT_ENC_KEY", value: { type: "generatedSecret", bytes: 16 } },
    // Realtime requires exactly 16 characters.
    { key: "REALTIME_DB_ENC_KEY", value: { type: "generatedSecret", bytes: 8 } },
    { key: "PG_META_CRYPTO_KEY", value: { type: "generatedSecret", bytes: 16 } },

    { key: "POSTGRES_HOST", value: { type: "fixed", value: "db" } },
    { key: "POSTGRES_DB", value: { type: "fixed", value: "postgres" } },
    { key: "POSTGRES_PORT", value: { type: "fixed", value: "5432" } },
    { key: "POSTGRES_USER", value: { type: "fixed", value: "postgres" } },
    { key: "POOLER_PROXY_PORT_TRANSACTION", value: { type: "fixed", value: "6543" } },
    { key: "POOLER_DEFAULT_POOL_SIZE", value: { type: "fixed", value: "20" } },
    { key: "POOLER_MAX_CLIENT_CONN", value: { type: "fixed", value: "100" } },
    { key: "POOLER_TENANT_ID", value: { type: "uuid" } },
    { key: "POOLER_DB_POOL_SIZE", value: { type: "fixed", value: "5" } },

    { key: "PGRST_DB_SCHEMAS", value: { type: "fixed", value: "public,storage,graphql_public" } },
    { key: "PGRST_DB_MAX_ROWS", value: { type: "fixed", value: "1000" } },
    { key: "PGRST_DB_EXTRA_SEARCH_PATH", value: { type: "fixed", value: "public" } },

    // Auth. SITE_URL and ADDITIONAL_REDIRECT_URLS should point at the app that
    // signs users in through this Supabase.
    { key: "SITE_URL", value: { type: "fixed", value: "http://localhost:3000" } },
    { key: "ADDITIONAL_REDIRECT_URLS", value: { type: "domainTemplate", value: "https://{host}/*,http://localhost:3000/*" } },
    { key: "JWT_EXPIRY", value: { type: "fixed", value: "3600" } },
    { key: "DISABLE_SIGNUP", value: { type: "fixed", value: "false" } },
    { key: "MAILER_URLPATHS_CONFIRMATION", value: { type: "fixed", value: "/auth/v1/verify" } },
    { key: "MAILER_URLPATHS_INVITE", value: { type: "fixed", value: "/auth/v1/verify" } },
    { key: "MAILER_URLPATHS_RECOVERY", value: { type: "fixed", value: "/auth/v1/verify" } },
    { key: "MAILER_URLPATHS_EMAIL_CHANGE", value: { type: "fixed", value: "/auth/v1/verify" } },
    { key: "ENABLE_EMAIL_SIGNUP", value: { type: "fixed", value: "true" } },
    { key: "ENABLE_EMAIL_AUTOCONFIRM", value: { type: "fixed", value: "false" } },
    // Placeholder SMTP settings (Dokploy's defaults) - replace them with a real
    // mail server, or set ENABLE_EMAIL_AUTOCONFIRM to true, before email signups work.
    { key: "SMTP_ADMIN_EMAIL", value: { type: "userEmail" } },
    { key: "SMTP_HOST", value: { type: "fixed", value: "supabase-mail" } },
    { key: "SMTP_PORT", value: { type: "fixed", value: "2500" } },
    { key: "SMTP_USER", value: { type: "fixed", value: "fake_mail_user" } },
    { key: "SMTP_PASS", value: { type: "fixed", value: "fake_mail_password" } },
    { key: "SMTP_SENDER_NAME", value: { type: "fixed", value: "fake_sender" } },
    { key: "ENABLE_ANONYMOUS_USERS", value: { type: "fixed", value: "false" } },
    { key: "ENABLE_PHONE_SIGNUP", value: { type: "fixed", value: "true" } },
    { key: "ENABLE_PHONE_AUTOCONFIRM", value: { type: "fixed", value: "true" } },

    { key: "STUDIO_DEFAULT_ORGANIZATION", value: { type: "fixed", value: "Default Organization" } },
    { key: "STUDIO_DEFAULT_PROJECT", value: { type: "fixed", value: "Default Project" } },
    { key: "OPENAI_API_KEY", value: { type: "empty" } },

    // Storage - local file backend. STORAGE_TENANT_ID becomes the top-level
    // prefix of every stored object: change it before the first upload, never after.
    { key: "GLOBAL_S3_BUCKET", value: { type: "fixed", value: "stub" } },
    { key: "REGION", value: { type: "fixed", value: "stub" } },
    { key: "STORAGE_S3_REGION", value: { type: "fixed", value: "auto" } },
    { key: "STORAGE_TENANT_ID", value: { type: "fixed", value: "stub" } },
    { key: "S3_PROTOCOL_ACCESS_KEY_ID", value: { type: "generatedSecret", bytes: 12 } },
    { key: "S3_PROTOCOL_ACCESS_KEY_SECRET", value: { type: "generatedSecret", bytes: 24 } },
    { key: "IMGPROXY_AUTO_WEBP", value: { type: "fixed", value: "true" } },
    { key: "FUNCTIONS_VERIFY_JWT", value: { type: "fixed", value: "false" } },
  ],
  composeYaml: `services:
  studio:
    image: supabase/studio:2026.08.03-sha-022b374
    restart: unless-stopped
    healthcheck:
      test:
        [
          "CMD-SHELL",
          "node -e \\"fetch('http://localhost:3000/api/platform/profile').then((r) => {if (r.status !== 200) throw new Error(r.status)})\\""
        ]
      timeout: 10s
      interval: 5s
      retries: 5
      start_period: 30s
    environment:
      HOSTNAME: "0.0.0.0"

      STUDIO_PG_META_URL: http://meta:8080
      POSTGRES_PORT: \${POSTGRES_PORT}
      POSTGRES_HOST: \${POSTGRES_HOST}
      POSTGRES_DB: \${POSTGRES_DB}
      POSTGRES_PASSWORD: \${POSTGRES_PASSWORD}

      # See: https://supabase.com/docs/guides/self-hosting/remove-superuser-access
      POSTGRES_USER_READ_WRITE: postgres

      PG_META_CRYPTO_KEY: \${PG_META_CRYPTO_KEY}
      PGRST_DB_SCHEMAS: \${PGRST_DB_SCHEMAS}
      PGRST_DB_MAX_ROWS: \${PGRST_DB_MAX_ROWS:-1000}
      PGRST_DB_EXTRA_SEARCH_PATH: \${PGRST_DB_EXTRA_SEARCH_PATH:-public}

      DEFAULT_ORGANIZATION_NAME: \${STUDIO_DEFAULT_ORGANIZATION}
      DEFAULT_PROJECT_NAME: \${STUDIO_DEFAULT_PROJECT}
      OPENAI_API_KEY: \${OPENAI_API_KEY:-}

      SUPABASE_URL: http://api-gw:8000
      SUPABASE_PUBLIC_URL: \${SUPABASE_PUBLIC_URL}
      SUPABASE_ANON_KEY: \${ANON_KEY:-\${ANON_KEY_ASYMMETRIC}}
      SUPABASE_SERVICE_KEY: \${SERVICE_ROLE_KEY:-\${SERVICE_ROLE_KEY_ASYMMETRIC}}
      AUTH_JWT_SECRET: \${JWT_SECRET}
      SUPABASE_PUBLISHABLE_KEY: \${SUPABASE_PUBLISHABLE_KEY:-}
      SUPABASE_SECRET_KEY: \${SUPABASE_SECRET_KEY:-}

      # Analytics (Logflare) was removed from the upstream self-hosted stack
      ENABLED_FEATURES_LOGS_ALL: "false"

      SNIPPETS_MANAGEMENT_FOLDER: /app/snippets
      EDGE_FUNCTIONS_MANAGEMENT_FOLDER: /app/edge-functions
    volumes:
      - ../files/volumes/snippets:/app/snippets:z
      - ../files/volumes/functions:/app/edge-functions:ro,z

  api-gw:
    image: envoyproxy/envoy:v1.39.0
    restart: unless-stopped
    healthcheck:
      # Using a TCP port check because this image does not include curl or wget.
      test: ["CMD-SHELL", "timeout 1 bash -c '</dev/tcp/127.0.0.1/8000'"]
      interval: 10s
      timeout: 5s
      retries: 3
    depends_on:
      studio:
        condition: service_healthy
    expose:
      - 8000
    volumes:
      - ../files/volumes/api/envoy/envoy.yaml:/etc/envoy/envoy.yaml:ro,z
      - ../files/volumes/api/envoy/cds.yaml:/etc/envoy/cds.yaml:ro,z
      - ../files/volumes/api/envoy/lds.template.yaml:/etc/envoy/lds.template.yaml:ro,z
      - ../files/volumes/api/envoy/docker-entrypoint.sh:/docker-entrypoint.sh:ro,z
    environment:
      ANON_KEY: \${ANON_KEY}
      SERVICE_ROLE_KEY: \${SERVICE_ROLE_KEY}
      SUPABASE_PUBLISHABLE_KEY: \${SUPABASE_PUBLISHABLE_KEY:-}
      SUPABASE_SECRET_KEY: \${SUPABASE_SECRET_KEY:-}
      ANON_KEY_ASYMMETRIC: \${ANON_KEY_ASYMMETRIC:-}
      SERVICE_ROLE_KEY_ASYMMETRIC: \${SERVICE_ROLE_KEY_ASYMMETRIC:-}
      SUPABASE_PUBLIC_URL: \${SUPABASE_PUBLIC_URL}
      DASHBOARD_USERNAME: \${DASHBOARD_USERNAME}
      DASHBOARD_PASSWORD: \${DASHBOARD_PASSWORD}
    entrypoint: ["/bin/sh", "/docker-entrypoint.sh"]

  auth:
    image: supabase/gotrue:v2.189.0
    restart: unless-stopped
    healthcheck:
      test:
        [
          "CMD",
          "wget",
          "--no-verbose",
          "--tries=1",
          "--spider",
          "http://localhost:9999/health"
        ]
      timeout: 5s
      interval: 5s
      retries: 3
    depends_on:
      db:
        condition: service_healthy
    environment:
      GOTRUE_MAILER_EXTERNAL_HOSTS: api-gw,\${SUPABASE_HOST}
      GOTRUE_API_HOST: 0.0.0.0
      GOTRUE_API_PORT: 9999
      API_EXTERNAL_URL: \${API_EXTERNAL_URL}

      GOTRUE_DB_DRIVER: postgres
      GOTRUE_DB_DATABASE_URL: postgres://supabase_auth_admin:\${POSTGRES_PASSWORD}@\${POSTGRES_HOST}:\${POSTGRES_PORT}/\${POSTGRES_DB}

      GOTRUE_SITE_URL: \${SITE_URL}
      GOTRUE_URI_ALLOW_LIST: \${ADDITIONAL_REDIRECT_URLS}
      GOTRUE_DISABLE_SIGNUP: \${DISABLE_SIGNUP}

      GOTRUE_JWT_ADMIN_ROLES: service_role
      GOTRUE_JWT_AUD: authenticated
      GOTRUE_JWT_DEFAULT_GROUP_NAME: authenticated
      GOTRUE_JWT_EXP: \${JWT_EXPIRY}
      GOTRUE_JWT_SECRET: \${JWT_SECRET}
      GOTRUE_JWT_KEYS: \${JWT_KEYS:-[]}
      GOTRUE_JWT_ISSUER: \${API_EXTERNAL_URL}

      GOTRUE_EXTERNAL_EMAIL_ENABLED: \${ENABLE_EMAIL_SIGNUP}
      GOTRUE_EXTERNAL_ANONYMOUS_USERS_ENABLED: \${ENABLE_ANONYMOUS_USERS}
      GOTRUE_MAILER_AUTOCONFIRM: \${ENABLE_EMAIL_AUTOCONFIRM}

      GOTRUE_SMTP_ADMIN_EMAIL: \${SMTP_ADMIN_EMAIL}
      GOTRUE_SMTP_HOST: \${SMTP_HOST}
      GOTRUE_SMTP_PORT: \${SMTP_PORT}
      GOTRUE_SMTP_USER: \${SMTP_USER}
      GOTRUE_SMTP_PASS: \${SMTP_PASS}
      GOTRUE_SMTP_SENDER_NAME: \${SMTP_SENDER_NAME}
      GOTRUE_MAILER_URLPATHS_INVITE: \${MAILER_URLPATHS_INVITE}
      GOTRUE_MAILER_URLPATHS_CONFIRMATION: \${MAILER_URLPATHS_CONFIRMATION}
      GOTRUE_MAILER_URLPATHS_RECOVERY: \${MAILER_URLPATHS_RECOVERY}
      GOTRUE_MAILER_URLPATHS_EMAIL_CHANGE: \${MAILER_URLPATHS_EMAIL_CHANGE}

      GOTRUE_EXTERNAL_PHONE_ENABLED: \${ENABLE_PHONE_SIGNUP}
      GOTRUE_SMS_AUTOCONFIRM: \${ENABLE_PHONE_AUTOCONFIRM}

  rest:
    image: postgrest/postgrest:v14.12
    restart: unless-stopped
    depends_on:
      db:
        condition: service_healthy
    healthcheck:
      test: [ "CMD", "postgrest", "--ready" ]
      interval: 5s
      timeout: 5s
      retries: 3
    environment:
      PGRST_DB_URI: postgres://authenticator:\${POSTGRES_PASSWORD}@\${POSTGRES_HOST}:\${POSTGRES_PORT}/\${POSTGRES_DB}
      PGRST_DB_SCHEMAS: \${PGRST_DB_SCHEMAS}
      PGRST_DB_MAX_ROWS: \${PGRST_DB_MAX_ROWS:-1000}
      PGRST_DB_EXTRA_SEARCH_PATH: \${PGRST_DB_EXTRA_SEARCH_PATH:-public}
      PGRST_DB_ANON_ROLE: anon
      PGRST_ADMIN_SERVER_PORT: 3001
      PGRST_ADMIN_SERVER_HOST: localhost
      # Accepts a plain-text symmetric secret, a single JWK, or a JWKS.
      PGRST_JWT_SECRET: \${JWT_JWKS:-\${JWT_SECRET}}
      PGRST_DB_USE_LEGACY_GUCS: "false"
      PGRST_APP_SETTINGS_JWT_SECRET: \${JWT_SECRET}
      PGRST_APP_SETTINGS_JWT_EXP: \${JWT_EXPIRY}
    command:
      [
        "postgrest"
      ]

  realtime:
    image: supabase/realtime:v2.102.3
    restart: unless-stopped
    depends_on:
      db:
        condition: service_healthy
    healthcheck:
      test:
        [
          "CMD-SHELL",
          "curl -sSfL --head -o /dev/null -H \\"Authorization: Bearer \${ANON_KEY:-\${ANON_KEY_ASYMMETRIC}}\\" http://localhost:4000/api/tenants/realtime-dev/health"
        ]
      timeout: 5s
      interval: 30s
      retries: 3
      start_period: 10s
    environment:
      PORT: 4000
      DB_HOST: \${POSTGRES_HOST}
      DB_PORT: \${POSTGRES_PORT}
      DB_USER: supabase_admin
      DB_PASSWORD: \${POSTGRES_PASSWORD}
      DB_NAME: \${POSTGRES_DB}
      DB_AFTER_CONNECT_QUERY: 'SET search_path TO _realtime'
      DB_ENC_KEY: \${REALTIME_DB_ENC_KEY:-supabaserealtime}
      # Legacy symmetric HS256 key
      API_JWT_SECRET: \${JWT_SECRET}
      # JWKS for token verification (EC public + legacy symmetric)
      API_JWT_JWKS: \${JWT_JWKS:-{"keys":[]}}
      SECRET_KEY_BASE: \${SECRET_KEY_BASE}
      METRICS_JWT_SECRET: \${JWT_SECRET}
      ERL_AFLAGS: -proto_dist inet_tcp
      DNS_NODES: "''"
      RLIMIT_NOFILE: "10000"
      APP_NAME: realtime
      SEED_SELF_HOST: "true"
      RUN_JANITOR: "true"
      DISABLE_HEALTHCHECK_LOGGING: "true"

  storage:
    image: supabase/storage-api:v1.60.4
    restart: unless-stopped
    depends_on:
      db:
        condition: service_healthy
      rest:
        condition: service_started
      imgproxy:
        condition: service_started
    healthcheck:
      test:
        [
          "CMD",
          "wget",
          "--no-verbose",
          "--tries=1",
          "--spider",
          "http://storage:5000/status"
        ]
      timeout: 5s
      interval: 5s
      retries: 3
      start_period: 10s
    volumes:
      - ../files/volumes/storage:/var/lib/storage:z
    environment:
      ANON_KEY: \${ANON_KEY:-\${ANON_KEY_ASYMMETRIC}}
      SERVICE_KEY: \${SERVICE_ROLE_KEY:-\${SERVICE_ROLE_KEY_ASYMMETRIC}}
      POSTGREST_URL: http://rest:3000
      # Legacy symmetric HS256 key
      AUTH_JWT_SECRET: \${JWT_SECRET}
      # JWKS for token verification (EC public + legacy symmetric)
      JWT_JWKS: \${JWT_JWKS:-{"keys":[]}}
      DATABASE_URL: postgres://supabase_storage_admin:\${POSTGRES_PASSWORD}@\${POSTGRES_HOST}:\${POSTGRES_PORT}/\${POSTGRES_DB}
      STORAGE_PUBLIC_URL: \${SUPABASE_PUBLIC_URL}
      REQUEST_ALLOW_X_FORWARDED_PATH: "true"
      FILE_SIZE_LIMIT: 52428800
      STORAGE_BACKEND: file
      # S3 bucket when using the s3 backend, directory name when using 'file'.
      GLOBAL_S3_BUCKET: \${GLOBAL_S3_BUCKET}
      # ── S3-compatible backend (Cloudflare R2, MinIO, AWS S3) ──────────────
      # Set STORAGE_BACKEND to s3 and uncomment these. See instructions.md.
      #GLOBAL_S3_ENDPOINT: <GLOBAL_S3_ENDPOINT>
      #GLOBAL_S3_FORCE_PATH_STYLE: "true"
      # ⛔ NOT \`REGION\`. storage-api reads STORAGE_S3_REGION first and falls back
      # to REGION, which this template ships as "stub" — a value the SDK will
      # sign with and the provider will reject. R2 wants "auto".
      #STORAGE_S3_REGION: <STORAGE_S3_REGION>
      # AWS SDK v3 adds a CRC32 to every PutObject; S3-compatible providers have
      # rejected it. This reverts to the pre-2025 WHEN_REQUIRED behaviour.
      #STORAGE_S3_DISABLE_CHECKSUM: "true"
      #AWS_ACCESS_KEY_ID: <AWS_ACCESS_KEY_ID>
      #AWS_SECRET_ACCESS_KEY: <AWS_SECRET_ACCESS_KEY>
      # ⛔ GLOBAL_S3_PROTOCOL appears in the official compose and is read NOWHERE
      # in supabase/storage. Setting it does nothing.
      # ✅ imgproxy needs no S3 configuration on the s3 backend: storage hands it a
      # presigned HTTPS URL (getSignedUrl, 600s), not an s3:// path. The shared
      # volume below simply goes unused.
      # ── end S3 block ──────────────────────────────────────────────────────
      # Read only by the \`file\` backend; inert once STORAGE_BACKEND is s3.
      FILE_STORAGE_BACKEND_PATH: /var/lib/storage
      TENANT_ID: \${STORAGE_TENANT_ID}
      REGION: \${REGION}
      ENABLE_IMAGE_TRANSFORMATION: "true"
      IMGPROXY_URL: http://imgproxy:5001
      S3_PROTOCOL_ACCESS_KEY_ID: \${S3_PROTOCOL_ACCESS_KEY_ID}
      S3_PROTOCOL_ACCESS_KEY_SECRET: \${S3_PROTOCOL_ACCESS_KEY_SECRET}

  imgproxy:
    image: darthsim/imgproxy:v3.30.1
    restart: unless-stopped
    volumes:
      - ../files/volumes/storage:/var/lib/storage:z
    healthcheck:
      test:
        [
          "CMD",
          "imgproxy",
          "health"
        ]
      timeout: 5s
      interval: 5s
      retries: 3
    environment:
      IMGPROXY_BIND: ":5001"
      IMGPROXY_LOCAL_FILESYSTEM_ROOT: /
      IMGPROXY_USE_ETAG: "true"
      IMGPROXY_AUTO_WEBP: \${IMGPROXY_AUTO_WEBP}
      IMGPROXY_MAX_SRC_RESOLUTION: 16.8

  meta:
    image: supabase/postgres-meta:v0.96.6
    restart: unless-stopped
    depends_on:
      db:
        condition: service_healthy
    environment:
      PG_META_PORT: 8080
      PG_META_DB_HOST: \${POSTGRES_HOST}
      PG_META_DB_PORT: \${POSTGRES_PORT}
      PG_META_DB_NAME: \${POSTGRES_DB}
      # See: https://supabase.com/docs/guides/self-hosting/remove-superuser-access
      PG_META_DB_USER: postgres
      PG_META_DB_PASSWORD: \${POSTGRES_PASSWORD}
      CRYPTO_KEY: \${PG_META_CRYPTO_KEY}

  functions:
    image: supabase/edge-runtime:v1.74.0
    restart: unless-stopped
    volumes:
      - ../files/volumes/functions:/home/deno/functions:z
      - deno-cache:/root/.cache/deno
    depends_on:
      api-gw:
        condition: service_healthy
    healthcheck:
      test: ["CMD-SHELL", "timeout 1 bash -c '</dev/tcp/127.0.0.1/9000'"]
      interval: 5s
      timeout: 5s
      retries: 3
    environment:
      # Legacy symmetric HS256 key
      JWT_SECRET: \${JWT_SECRET}
      # JWKS for token verification (EC public + legacy symmetric)
      SUPABASE_JWKS: \${JWT_JWKS:-{"keys":[]}}
      SUPABASE_URL: http://api-gw:8000
      # Auth signs tokens with API_EXTERNAL_URL as the issuer, but SUPABASE_URL
      # above is the INTERNAL gateway address. A function that derives its
      # expected issuer from SUPABASE_URL - which is what the official
      # _shared/jwt/default.ts example does - therefore rejects every valid
      # token. SB_JWT_ISSUER is the override that example already prefers.
      SB_JWT_ISSUER: \${API_EXTERNAL_URL}
      SUPABASE_PUBLIC_URL: \${SUPABASE_PUBLIC_URL}
      SUPABASE_ANON_KEY: \${ANON_KEY:-\${ANON_KEY_ASYMMETRIC}}
      SUPABASE_SERVICE_ROLE_KEY: \${SERVICE_ROLE_KEY:-\${SERVICE_ROLE_KEY_ASYMMETRIC}}
      SUPABASE_PUBLISHABLE_KEYS: "{\\"default\\":\\"\${SUPABASE_PUBLISHABLE_KEY:-}\\"}"
      SUPABASE_SECRET_KEYS: "{\\"default\\":\\"\${SUPABASE_SECRET_KEY:-}\\"}"
      SUPABASE_DB_URL: postgresql://postgres:\${POSTGRES_PASSWORD}@\${POSTGRES_HOST}:\${POSTGRES_PORT}/\${POSTGRES_DB}
      VERIFY_JWT: "\${FUNCTIONS_VERIFY_JWT}"
    command:
      [
        "start",
        "--main-service",
        "/home/deno/functions/main"
      ]

  db:
    # Major upgrade from Postgres 15 requires a dump/restore for existing installs.
    # See: https://github.com/orgs/supabase/discussions/46080
    image: supabase/postgres:17.6.1.136
    restart: unless-stopped
    volumes:
      - ../files/volumes/db/realtime.sql:/docker-entrypoint-initdb.d/migrations/99-realtime.sql:Z
      - ../files/volumes/db/webhooks.sql:/docker-entrypoint-initdb.d/init-scripts/98-webhooks.sql:Z
      - ../files/volumes/db/roles.sql:/docker-entrypoint-initdb.d/init-scripts/99-roles.sql:Z
      - ../files/volumes/db/jwt.sql:/docker-entrypoint-initdb.d/init-scripts/99-jwt.sql:Z
      - ../files/volumes/db/data:/var/lib/postgresql/data:Z
      - ../files/volumes/db/_supabase.sql:/docker-entrypoint-initdb.d/migrations/97-_supabase.sql:Z
      - ../files/volumes/db/logs.sql:/docker-entrypoint-initdb.d/migrations/99-logs.sql:Z
      - ../files/volumes/db/pooler.sql:/docker-entrypoint-initdb.d/migrations/99-pooler.sql:Z
      - db-config:/etc/postgresql-custom
    healthcheck:
      test:
        [
          "CMD",
          "pg_isready",
          "-U",
          "postgres",
          "-h",
          "localhost"
        ]
      interval: 5s
      timeout: 5s
      retries: 15
      start_period: 60s
    environment:
      POSTGRES_HOST: /var/run/postgresql
      PGPORT: \${POSTGRES_PORT}
      POSTGRES_PORT: \${POSTGRES_PORT}
      PGPASSWORD: \${POSTGRES_PASSWORD}
      POSTGRES_PASSWORD: \${POSTGRES_PASSWORD}
      PGDATABASE: \${POSTGRES_DB}
      POSTGRES_DB: \${POSTGRES_DB}
      JWT_SECRET: \${JWT_SECRET}
      JWT_EXP: \${JWT_EXPIRY}
    command:
      [
        "postgres",
        "-c",
        "config_file=/etc/postgresql/postgresql.conf",
        "-c",
        "log_min_messages=fatal"
      ]

  supavisor:
    image: supabase/supavisor:2.9.5
    restart: unless-stopped
    expose:
      - "5432"
      - "6543"
    volumes:
      - ../files/volumes/pooler/pooler.exs:/etc/pooler/pooler.exs:ro,z
    healthcheck:
      test:
        [
          "CMD",
          "curl",
          "-sSfL",
          "--head",
          "-o",
          "/dev/null",
          "http://127.0.0.1:4000/api/health"
        ]
      interval: 10s
      timeout: 5s
      retries: 10
      start_period: 30s
    depends_on:
      db:
        condition: service_healthy
    environment:
      PORT: 4000
      POSTGRES_PORT: \${POSTGRES_PORT}
      POSTGRES_HOST: \${POSTGRES_HOST}
      POSTGRES_DB: \${POSTGRES_DB}
      POSTGRES_PASSWORD: \${POSTGRES_PASSWORD}
      DATABASE_URL: ecto://supabase_admin:\${POSTGRES_PASSWORD}@\${POSTGRES_HOST}:\${POSTGRES_PORT}/_supabase
      CLUSTER_POSTGRES: "true"
      SECRET_KEY_BASE: \${SECRET_KEY_BASE}
      VAULT_ENC_KEY: \${VAULT_ENC_KEY}
      API_JWT_SECRET: \${JWT_SECRET}
      METRICS_JWT_SECRET: \${JWT_SECRET}
      REGION: local
      ERL_AFLAGS: -proto_dist inet_tcp
      POOLER_TENANT_ID: \${POOLER_TENANT_ID}
      POOLER_DEFAULT_POOL_SIZE: \${POOLER_DEFAULT_POOL_SIZE}
      POOLER_MAX_CLIENT_CONN: \${POOLER_MAX_CLIENT_CONN}
      POOLER_POOL_MODE: transaction
      DB_POOL_SIZE: \${POOLER_DB_POOL_SIZE}
    command:
      [
        "/bin/sh",
        "-c",
        "/app/bin/migrate && /app/bin/supavisor eval \\"$$(cat /etc/pooler/pooler.exs)\\" && /app/bin/server"
      ]

volumes:
  db-config:
  deno-cache:
`,
};
