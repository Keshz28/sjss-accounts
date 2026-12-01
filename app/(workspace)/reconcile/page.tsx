import { redirect } from 'next/navigation';
import { snapshot } from '@/lib/server/data';
import { ReconciliationWorkspace } from '@/components/reconciliation';
export default async function Reconcile() {
  const s = await snapshot();
  if (s.membership.role === 'staff') redirect('/transactions');
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">CONFIDENCE IN EVERY BALANCE</span>
          <h1>Bank reconciliation</h1>
          <p>Bring your statement and your books into agreement, one match at a time.</p>
        </div>
      </div>
      <ReconciliationWorkspace s={s} />
    </>
  );
}
