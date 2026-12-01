// Confirms a registered sign-in's email without the emailed link, e.g. for the first owner
// account before email delivery is set up. Usage: npm run user:confirm -- you@example.com
import pg from 'pg';

const email = process.argv[2]?.trim().toLowerCase();
const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!email || !url) {
  console.error(
    'Usage: npm run user:confirm -- you@example.com   (needs DATABASE_URL in .env.local)',
  );
  process.exit(1);
}
const client = new pg.Client({
  // Same as lib/server/db.ts: pin strict certificate checks for Neon's sslmode=require.
  connectionString: url.replace(/([?&]sslmode=)(require|prefer|verify-ca)(?=&|$)/, '$1verify-full'),
  connectionTimeoutMillis: 30_000,
});
try {
  await client.connect();
  const { rows } = await client.query(
    `update auth.users set email_confirmed_at = coalesce(email_confirmed_at, now()), updated_at = now()
     where email = $1 returning email`,
    [email],
  );
  console.log(
    rows.length
      ? `Confirmed ${rows[0].email}. You can now sign in.`
      : `No account found for ${email}. Sign up on the site first, then run this again.`,
  );
  if (!rows.length) process.exitCode = 1;
} catch (error) {
  console.error(`Could not confirm the account: ${error.message}`);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
