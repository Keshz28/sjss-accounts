import { redirect } from 'next/navigation';
import { snapshot } from '@/lib/server/data';
import { CommandForm } from '@/components/command-form';
export default async function Accounts() {
  const s = await snapshot();
  if (s.membership.role === 'staff') redirect('/transactions');
  const manage = ['owner', 'admin'].includes(s.membership.role);
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">A PLACE FOR EVERY ENTRY</span>
          <h1>Chart of accounts</h1>
          <p>Group your records into assets, liabilities, equity, income, and expenses.</p>
        </div>
      </div>
      {manage && (
        <details className="card">
          <summary>Add an account</summary>
          <CommandForm
            action="account"
            label="Create account"
            fields={[
              { name: 'code', label: 'Account code', required: true },
              { name: 'name', label: 'Account name', required: true },
              {
                name: 'type',
                label: 'Group',
                options: ['asset', 'liability', 'equity', 'income', 'expense'].map((v) => ({
                  value: v,
                  label: v,
                })),
              },
              { name: 'is_cash', label: 'Cash or bank account (assets only)', type: 'checkbox' },
            ]}
          />
        </details>
      )}
      <section className="card">
        <p className="notice">
          Everyday running costs are expenses. Long-lived equipment may be a capital asset. Accounts
          are retained to keep historical reports stable.
        </p>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Code</th>
                <th>Account</th>
                <th>Group</th>
                <th>Cash / bank</th>
              </tr>
            </thead>
            <tbody>
              {s.accounts.map((a) => (
                <tr key={a.id}>
                  <td>{a.code}</td>
                  <td>{a.name}</td>
                  <td>
                    <span className="badge">{a.type}</span>
                  </td>
                  <td>{a.is_cash ? 'Yes' : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
