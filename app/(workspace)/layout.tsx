import { context, snapshot } from '@/lib/server/data';
import { Shell } from '@/components/shell';
export const dynamic = 'force-dynamic';
export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const s = await snapshot();
  const { user } = await context();
  return (
    <Shell org={s.org} membership={s.membership} email={user.email ?? 'Account'}>
      {children}
    </Shell>
  );
}
