# Urvoic deployment

Provision PostgreSQL. On an empty database, apply SUPABASE_DATABASE_SCHEMA.sql. Apply the numbered SQL files in migrations/ in order to fresh and existing databases using psql with ON_ERROR_STOP=1 or the Supabase SQL editor. The Flask database role needs access to the schema.

Before upgrading live data, restore a backup into a disposable database and apply the migration. It stops on duplicate normalized society names. Review pre-existing business memberships and historical paid records since older versions accepted self-selected associations and did not record gateway proof.

Deploy app:app with one Gunicorn worker and threads for Socket.IO. Set APP_ENV=production, DATABASE_URL, a stable SECRET_KEY and the allowed public origin. Set GOOGLE_OAUTH_REDIRECT_URI and SMTP details where applicable.

For checkout, use a Razorpay test merchant first. List only societies authorized to settle to that merchant. Configure automatic capture and the payment.captured webhook at /api/payments/razorpay/webhook. Society admins record offline payments for resident society bills.

## Render Free startup

An existing Render service applies pending revisions to its configured Urvoic PostgreSQL database before starting the web worker. The runner checks for the Urvoic baseline, serializes migrations with a transaction lock, and commits the schema changes together. A migration error stops the new worker from starting. New databases still need the documented baseline installed first.

## Cloudflare R2 media

Set the R2 account, access key, secret key, and bucket environment variables shown in .env.example. Urvoic uses the existing findyourole-staging-resumes bucket and confines its object operations to urvoic/media/. Urvoic uploads and reads these objects using R2 customer-provided encryption keys. Set R2_MEDIA_ENCRYPTION_KEY to a stable, base64-encoded 32-byte server secret, or leave it unset to derive the key from the stable SECRET_KEY already configured for the app. Preserve the resulting media key across deploys and secret rotation so existing images stay readable. The authenticated Flask image endpoints enforce the relevant society or account permissions. Images already stored in PostgreSQL remain readable.

## Platform administration

Run `flask --app app create-super-admin admin@example.com` from an operator environment connected to the production database. The command prompts for a unique password of at least 15 characters. Sign in with username `admin` on the standard login page. To change the password, run the same command with the registered email and `--reset-password`. A Render Free service does not include an interactive shell, so use an authorized operator environment with the production settings.

Super Admin can issue a platform bill to an active society admin or an active business account and record receipts already collected by bank transfer, UPI or cash. Business platform bills are billed directly to the business account and do not count as society dues or booking charges. To enable online payment of platform bills, set `RAZORPAY_PLATFORM_ENABLED=true` with the merchant keys and signed webhook configured. Enable only with the merchant account authorized to receive Urvoic platform charges. The `RAZORPAY_SOCIETIES` allowlist continues to control resident checkout.

Business memberships already granted are visible and can be revoked in the Super Admin dashboard.

## Chat message retention

The authenticated chat API shows only messages sent within the last seven days. This includes conversation history, last-message previews, and user photos tied to a message. PostgreSQL migration 006 adds an indexed, bounded purge and a private-by-default group access table. It schedules the purge every 15 minutes if the project's existing Supabase Cron is usable by the database role. The app also runs a bounded fallback sweep on chat activity; its database advisory lock avoids overlapping jobs. On a sleeping free web service without a database schedule, physical removal resumes on the next chat access. No configuration enables public access to messages. Managed backup copies follow the database provider's backup retention.

After the owner approves enabling destruction of already-expired rows, verify the scheduled job on the **actual Urvoic database** (do not run it on another project). If Supabase Cron is not enabled, ask the project operator to enable it and schedule `SELECT public.urvoic_purge_chat_messages(5000)` every 15 minutes. Do not expose the purge through a client API. The operator can run one bounded sweep through `flask --app app purge-expired-chat-messages`.


## Account email and verification

Configure `RESEND_API_KEY`, `URVOIC_EMAIL_FROM` (on a verified sender domain), and
`URVOIC_PUBLIC_BASE_URL` (the HTTPS origin users open) in the deployment's
secret settings. The app uses Resend over HTTPS. The existing `SMTP_*` settings
are a fallback for a host that supports outbound SMTP with TLS; Render Free
blocks the standard SMTP ports. Never commit an API key or send it in chat.

Verify that a password reset arrives at an authorized test inbox before setting
`SIGNUP_EMAIL_VERIFICATION_ENABLED=true` or exposing Forgot password with
`PASSWORD_RECOVERY_UI_ENABLED=true`. Both switches default to off so new users
are not stranded. With signup verification on, new local signups must verify their email;
members who need society approval still have to be approved after verification.
Existing users are not forced to re-verify. Email verification links expire in
24 hours. Password resets expire in one hour, are single-use, and invalidate
existing browser sessions for that account. Google OAuth code remains available
but the homepage sign-in option is hidden.
