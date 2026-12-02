import { redirect } from 'next/navigation';
import { context, snapshot } from '@/lib/server/data';
import { OrganizationForm } from '@/components/organization-form';
import { CommandForm } from '@/components/command-form';
import { chooseOrganization } from '@/lib/server/actions';
import { today } from '@/lib/domain/validation';
import { asUser, asSystem } from '@/lib/server/db';
import type { Membership, Organization } from '@/lib/domain/types';
export default async function Settings() {
  const s = await snapshot();
  if (!['owner', 'admin'].includes(s.membership.role)) redirect('/');
  const { user, memberships } = await context();
  // Row-level security limits both lists to businesses/members this user may see.
  const { orgs, members } = await asUser(user.id, async (sql) => ({
    orgs: await sql<Organization>('select * from public.organizations order by name'),
    members: await sql<Membership>('select * from public.memberships where org_id = $1', [
      s.org.id,
    ]),
  }));
  // Show each member's email so the owner can recognise people. Only owners/admins reach
  // this page, and only emails of this business's own members are read.
  const emails = new Map(
    (
      await asSystem((sql) =>
        sql<{ id: string; email: string }>('select id, email from auth.users where id = any($1)', [
          members.map((m) => m.user_id),
        ]),
      )
    ).map((u) => [u.id, u.email]),
  );
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">SET UP FOR YOUR BUSINESS</span>
          <h1>Settings & audit</h1>
          <p>Business preferences, access, and a history you can follow.</p>
        </div>
      </div>
      <div className="stack">
        <section className="card">
          <h2>Business settings</h2>
          <OrganizationForm org={s.org} />
        </section>
        <div className="two-column">
          <section className="card stack">
            <h2>Close or reopen a month</h2>
            <p className="muted">
              Closed months reject new postings and reconciliation changes. Reopening requires a
              reason and is recorded in the audit trail.
            </p>
            <CommandForm
              action="period"
              label="Update period lock"
              confirmText="Change this accounting period’s lock? This action will be recorded in the audit trail."
              fields={[
                {
                  name: 'month',
                  label: 'Month (first day)',
                  type: 'date',
                  defaultValue: `${today(s.org.timezone).slice(0, 7)}-01`,
                  required: true,
                },
                {
                  name: 'closed',
                  label: 'Close this period (unchecked means reopen)',
                  type: 'checkbox',
                },
                { name: 'reason', label: 'Reason', required: true },
              ]}
            />
            <ul className="plain-list">
              {s.periods.map((p) => (
                <li key={p.id}>
                  <strong>{p.month.slice(0, 7)}</strong>
                  <span className="badge">{p.closed ? 'Closed' : 'Open'}</span>
                  <small>{p.reason}</small>
                </li>
              ))}
            </ul>
          </section>
          <section className="card stack">
            <h2>Workspace & access</h2>
            <p className="small wrap">
              Your user ID: <code>{user.id}</code>
            </p>
            {memberships.length > 1 && (
              <form className="inline-form" action={chooseOrganization}>
                <label>
                  Active business
                  <select name="org_id" defaultValue={s.org.id}>
                    {orgs?.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button className="secondary">Switch</button>
              </form>
            )}
            {s.membership.role === 'owner' ? (
              <>
                <p className="muted">
                  To add someone: they create an account on the sign-in page and confirm their
                  email. Then enter their email address here and choose their access. No email is
                  sent to them.
                </p>
                <CommandForm
                  action="member"
                  label="Set member access"
                  confirmText="Grant or change this person’s business access? Check the email address and permissions."
                  fields={[
                    { name: 'user_id', label: 'Their email address (or user ID)', required: true },
                    {
                      name: 'role',
                      label: 'Role',
                      defaultValue: 'bookkeeper',
                      options: [
                        { value: 'bookkeeper', label: 'Bookkeeper — financial records' },
                        { value: 'staff', label: 'Staff — own expense drafts only' },
                        { value: 'admin', label: 'Admin — settings, financial and staff data' },
                      ],
                    },
                    {
                      name: 'payroll_access',
                      label: 'Allow bookkeeper to see staff and staff payments',
                      type: 'checkbox',
                    },
                  ]}
                />
              </>
            ) : (
              <p className="notice">Only the owner can grant or change membership.</p>
            )}
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Member</th>
                    <th>Role</th>
                    <th>Staff access</th>
                  </tr>
                </thead>
                <tbody>
                  {members?.map((m) => (
                    <tr key={m.id}>
                      <td className="small wrap">
                        {emails.get(m.user_id) ?? 'Unknown account'}
                        <br />
                        <span className="muted">{m.user_id}</span>
                      </td>
                      <td>{m.role}</td>
                      <td>
                        {['owner', 'admin'].includes(m.role) || m.payroll_access ? 'Yes' : 'No'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {s.membership.role === 'owner' && (
              <details>
                <summary>Revoke a member’s access</summary>
                <CommandForm
                  action="remove_member"
                  label="Revoke access"
                  confirmText="Remove this member from the business? Their audit history and financial records will remain."
                  fields={[
                    {
                      name: 'user_id',
                      label: 'Email address (or user ID) to remove',
                      required: true,
                    },
                  ]}
                />
              </details>
            )}
            <p className="small muted">
              Owner/admin: all business records. Bookkeeper: accounts and financial records; staff
              detail needs explicit access. Staff: own expense drafts only. Account-level wage
              totals remain visible to bookkeepers.
            </p>
          </section>
        </div>
        <section className="card">
          <h2>Audit trail</h2>
          <p className="muted">Latest 100 events. Full history is retained in the database.</p>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Time (UTC)</th>
                  <th>Action</th>
                  <th>Actor</th>
                  <th>Record</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {s.audit.map((a) => (
                  <tr key={a.id}>
                    <td>{a.created_at}</td>
                    <td>{a.action}</td>
                    <td title={a.actor}>{a.actor.slice(0, 8)}</td>
                    <td title={a.record_id}>{a.record_id.slice(0, 8)}</td>
                    <td>
                      <details>
                        <summary>Before / after</summary>
                        <pre className="audit-json">
                          {JSON.stringify(
                            { before: a.before_value, after: a.after_value },
                            null,
                            2,
                          )}
                        </pre>
                      </details>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <section className="card">
          <h2>Scope & data care</h2>
          <p>
            One base currency per business. No automatic SST, tax filings, statutory payroll,
            customer invoice issuance, or inventory valuation. Staff payments are manually recorded;
            consult a qualified accountant for tax and payroll obligations.
          </p>
          <p>
            Export reports as CSV/PDF regularly. Receipt files are stored in the database, so a
            database backup includes them; see README.md for backup, restore, deployment, and
            retention instructions.
          </p>
        </section>
      </div>
    </>
  );
}
