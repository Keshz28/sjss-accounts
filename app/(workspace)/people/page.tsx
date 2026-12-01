import { redirect } from 'next/navigation';
import { snapshot } from '@/lib/server/data';
import { CommandForm } from '@/components/command-form';
export default async function People() {
  const s = await snapshot();
  if (s.membership.role === 'staff') redirect('/transactions');
  const payroll = ['owner', 'admin'].includes(s.membership.role) || s.membership.payroll_access;
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">THE PEOPLE BEHIND THE NUMBERS</span>
          <h1>People & contacts</h1>
          <p>Keep everyday records together without collecting unnecessary personal details.</p>
        </div>
      </div>
      <div className="two-column">
        <section className="card stack">
          <h2>Vendors & customers</h2>
          <CommandForm
            action="contact"
            label="Add contact"
            fields={[
              { name: 'name', label: 'Contact name', required: true },
              {
                name: 'kind',
                label: 'Type',
                options: [
                  { value: 'vendor', label: 'Vendor' },
                  { value: 'customer', label: 'Customer' },
                  { value: 'other', label: 'Other' },
                ],
              },
            ]}
          />
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Type</th>
                </tr>
              </thead>
              <tbody>
                {s.contacts.map((c) => (
                  <tr key={c.id}>
                    <td>{c.name}</td>
                    <td>{c.kind}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!s.contacts.length && (
              <p className="empty">
                No contacts yet. You can also type a payee directly when recording an entry.
              </p>
            )}
          </div>
        </section>
        {payroll && (
          <section className="card stack">
            <h2>Staff directory</h2>
            <p className="notice">
              Restricted to members with staff-payment access. No identity numbers or bank details
              are collected.
            </p>
            <CommandForm
              action="staff"
              label="Add staff member"
              fields={[
                { name: 'name', label: 'Staff name', required: true, maxLength: 160 },
                {
                  name: 'description',
                  label: 'Description',
                  type: 'textarea',
                  maxLength: 500,
                  hint: 'Optional details, e.g. driver or part-time assistant.',
                },
              ]}
            />
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Description</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {s.staff.map((c) => (
                    <tr key={c.id}>
                      <td>{c.name}</td>
                      <td>{c.description || '—'}</td>
                      <td>{c.active ? 'Active' : 'Inactive'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!s.staff.length && (
                <p className="empty">
                  No staff yet. You can also add someone while recording a staff payment.
                </p>
              )}
            </div>
          </section>
        )}
      </div>
    </>
  );
}
