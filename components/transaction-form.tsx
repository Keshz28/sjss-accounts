'use client';
import { useHydrated } from './use-hydrated';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Plus, Trash2, Paperclip, Check, Save } from 'lucide-react';
import { saveDraft, command, uploadReceipt, replaceTransaction } from '@/lib/server/actions';
import type { Transaction, Kind, Staff, Project } from '@/lib/domain/types';
import type { TransactionFormData } from './form-data';
import type { TransactionInput } from '@/lib/domain/validation';
import { decimal, money, minor } from '@/lib/domain/money';
import { prepareTransaction, accountFitsKind } from '@/lib/domain/accounting';
const kinds: { value: Kind; label: string }[] = [
  { value: 'expense', label: 'Purchase / expense' },
  { value: 'income', label: 'Income / receipt' },
  { value: 'staff_payment', label: 'Staff payment' },
  { value: 'transfer', label: 'Between own accounts' },
  { value: 'contribution', label: 'Owner contribution' },
  { value: 'drawing', label: 'Owner drawing' },
  { value: 'refund', label: 'Supplier refund' },
  { value: 'credit_note', label: 'Customer refund / credit' },
  { value: 'bill', label: 'Unpaid vendor bill' },
  { value: 'bill_payment', label: 'Pay a vendor bill' },
  { value: 'adjustment', label: 'Manual adjustment' },
];
export function TransactionForm({
  s,
  initial,
  paymentPreference,
  projectPreference,
  replaces,
}: {
  /** ID of the posted entry being edited; the form then saves a corrected replacement. */
  replaces?: string;
  s: TransactionFormData;
  initial?: Transaction;
  paymentPreference?: string;
  projectPreference?: string;
}) {
  const hydrated = useHydrated();
  const router = useRouter();
  const staffRole = s.membership.role === 'staff';
  const canPayroll = ['owner', 'admin'].includes(s.membership.role) || s.membership.payroll_access;
  const cash = s.accounts.filter((a) => a.is_cash && a.active),
    expense = s.accounts.find((a) => a.code === '5000')?.id ?? '',
    wages = s.accounts.find((a) => a.code === '5300')?.id ?? expense,
    liability = s.accounts.find((a) => a.code === '2100')?.id ?? '';
  const p = s.payroll.find((p) => p.transaction_id === initial?.id);
  const date = s.defaultDate;
  const dec = (v: string) => decimal(v, s.org.precision);
  const [kind, setKind] = useState<Kind>(initial?.kind ?? 'expense');
  // Editing a posted entry creates a corrected copy with its own ID (see replaceTransaction).
  const [id] = useState(() => (replaces ? undefined : initial?.id) ?? crypto.randomUUID());
  const [version, setVersion] = useState(replaces ? 0 : (initial?.version ?? 0));
  const [projectSelection, setProjectSelection] = useState(
    initial?.project_id ?? projectPreference ?? '',
  );
  const [newProjectId, setNewProjectId] = useState(() => crypto.randomUUID());
  const [createdProjects, setCreatedProjects] = useState<Project[]>([]);
  const availableProjects = [
    ...s.projects,
    ...createdProjects.filter(
      (project) => !s.projects.some((existing) => existing.id === project.id),
    ),
  ];
  const [staffSelection, setStaffSelection] = useState(
    initial?.staff_id ?? (s.staff.some((person) => person.active) ? '' : 'new'),
  );
  const [newStaffId, setNewStaffId] = useState(() => crypto.randomUUID());
  const [createdStaff, setCreatedStaff] = useState<Staff[]>([]);
  const staffMembers = [
    ...s.staff,
    ...createdStaff.filter((person) => !s.staff.some((existing) => existing.id === person.id)),
  ];
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  const [payment, setPayment] = useState(
    initial?.payment_account_id ??
      paymentPreference ??
      cash.find((a) => a.code === '1010')?.id ??
      cash[0]?.id ??
      '',
  );
  const [splits, setSplits] = useState<
    { account_id: string; amount: string; side: 'debit' | 'credit'; item: string }[]
  >(
    initial
      ? s.splits
          .filter((x) => x.transaction_id === initial.id)
          .map((x) => ({
            account_id: x.account_id,
            amount: dec(x.amount),
            side: x.side,
            item: x.item ?? '',
          }))
      : [{ account_id: '', amount: '', side: 'debit', item: '' }],
  );
  // Running total of the item lines, shown so it can be checked against the receipt.
  const linesTotal = (() => {
    try {
      return splits.reduce((t, x) => t + minor(x.amount || '0', s.org.precision), 0n);
    } catch {
      return null;
    }
  })();
  // Only accounts the posting rules accept for this type are offered, so a wrong pick is
  // impossible rather than an error at save time.
  const splitAccounts = s.accounts.filter(
    (a) => a.active && accountFitsKind(kind, a) && !(kind === 'transfer' && a.id === payment),
  );
  function changeKind(next: Kind) {
    setKind(next);
    const fits = s.accounts.filter(
      (a) => a.active && accountFitsKind(next, a) && !(next === 'transfer' && a.id === payment),
    );
    const preferred = { contribution: '3000', drawing: '3100' }[next as string];
    const a = fits.find((a) => a.code === preferred) ?? fits[0];
    // Expense-like types have many sensible categories, so let the user choose unless only one fits.
    const choose = ['expense', 'bill', 'refund', 'adjustment'].includes(next) && fits.length > 1;
    const fallback = choose ? '' : (a?.id ?? '');
    // Keep the amounts and item names already typed; only swap accounts that don't fit.
    setSplits(
      splits.map((x) => ({
        ...x,
        account_id: fits.some((f) => f.id === x.account_id) ? x.account_id : fallback,
        side: 'debit',
      })),
    );
    if (next === 'bill') setPayment(s.accounts.find((a) => a.code === '2000')?.id ?? '');
    else if (!cash.some((a) => a.id === payment)) setPayment(cash[0]?.id ?? '');
  }
  async function submit(form: HTMLFormElement, post: boolean) {
    setMessage('');
    const fd = new FormData(form);
    const get = (k: string) => String(fd.get(k) ?? '');
    const raw: TransactionInput = {
      id,
      version,
      kind,
      date: get('date'),
      // Description is optional: fall back to the transaction type so the record still reads well.
      description:
        get('description').trim() || (kinds.find((k) => k.value === kind)?.label ?? 'Transaction'),
      payee: get('payee'),
      contact_id: get('contact_id'),
      staff_id: kind === 'staff_payment' && staffSelection !== 'new' ? staffSelection : '',
      project_id: projectSelection === 'new' ? '' : projectSelection,
      new_project:
        projectSelection === 'new'
          ? { id: newProjectId, name: get('project_name'), description: get('project_description') }
          : null,
      new_staff:
        kind === 'staff_payment' && staffSelection === 'new'
          ? { id: newStaffId, name: get('staff_name'), description: get('staff_description') }
          : null,
      payment_account_id: kind === 'adjustment' ? '' : payment,
      payment_method:
        kind === 'bill'
          ? 'unpaid'
          : kind === 'adjustment'
            ? 'other'
            : (get('payment_method') as TransactionInput['payment_method']),
      reference: get('reference'),
      related_id: get('related_id'),
      due_date: get('due_date'),
      tax_amount: get('tax_amount') || '0',
      tax_code: get('tax_code'),
      tax_rate: get('tax_rate'),
      notes: get('notes'),
      tags: get('tags'),
      splits:
        kind === 'staff_payment'
          ? [{ account_id: get('expense_account_id'), amount: get('gross'), side: 'debit' }]
          : splits,
      payroll:
        kind === 'staff_payment'
          ? {
              period_start: get('period_start'),
              period_end: get('period_end'),
              gross: get('gross'),
              additions: get('additions') || '0',
              reimbursements: get('reimbursements') || '0',
              deductions: get('deductions') || '0',
              employer: get('employer') || '0',
              expense_account_id: get('expense_account_id'),
              liability_account_id: get('liability_account_id'),
              statutory_note: get('statutory_note'),
            }
          : null,
    };
    let prepared;
    try {
      prepared = prepareTransaction(raw, s.accounts, s.org.precision);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Check your entries.');
      return;
    }
    if (replaces) {
      if (
        !window.confirm(
          `Save changes (${money(prepared.amount, s.org.currency, s.org.precision)} on ${raw.date})? The original entry is cancelled on its own date and this corrected version takes its place. Both stay in the audit history.`,
        )
      )
        return;
      setBusy(true);
      try {
        const result = await replaceTransaction(raw, replaces);
        if (!result.ok) throw new Error(result.message);
        const file = fd.get('receipt');
        if (file instanceof File && file.size) {
          const upload = new FormData();
          upload.set('transaction_id', id);
          upload.set('file', file);
          const attached = await uploadReceipt(upload);
          // The correction is already saved; don't leave the user on a form that can't resubmit.
          if (!attached.ok)
            window.alert(
              `Changes saved, but the new receipt was not attached: ${attached.message}`,
            );
        }
        router.push(`/transactions/${id}`);
      } catch (e) {
        setMessage(e instanceof Error ? e.message : 'Unable to save. Please retry.');
        setBusy(false);
      }
      return;
    }
    if (
      post &&
      !window.confirm(
        `Post ${money(prepared.amount, s.org.currency, s.org.precision)} on ${raw.date}? This creates a permanent balanced journal. You can edit it later if needed.`,
      )
    )
      return;
    setBusy(true);
    try {
      const saved = await saveDraft(raw);
      if (!saved.ok) throw new Error(saved.message);
      const tx = saved.data as unknown as Transaction;
      setVersion(tx.version);
      if (raw.new_project && tx.project_id) {
        const project = raw.new_project;
        const projectId = tx.project_id;
        setCreatedProjects((current) => [
          ...current.filter((item) => item.id !== projectId),
          {
            ...project,
            id: projectId,
            org_id: s.org.id,
            status: 'active',
            created_at: new Date().toISOString(),
          },
        ]);
        setProjectSelection(projectId);
      }
      if (raw.new_staff && tx.staff_id) {
        setCreatedStaff((current) => [
          ...current.filter((person) => person.id !== tx.staff_id),
          {
            ...raw.new_staff!,
            id: tx.staff_id!,
            name: raw.new_staff!.name.trim(),
            description: raw.new_staff!.description.trim(),
            org_id: s.org.id,
            staff_code: '',
            active: true,
          },
        ]);
        setStaffSelection(tx.staff_id);
      }
      const file = fd.get('receipt');
      if (file instanceof File && file.size) {
        const upload = new FormData();
        upload.set('transaction_id', id);
        upload.set('file', file);
        const result = await uploadReceipt(upload);
        if (!result.ok) throw new Error(`Draft saved. ${result.message}`);
      }
      if (post) {
        const result = await command('post', { id, version: tx.version });
        if (!result.ok) throw new Error(`Draft saved. ${result.message}`);
      }

      // The server actions above already invalidated cached pages, so this navigation loads
      // fresh data; a separate refresh would render the page a second time.
      router.push(`/transactions/${id}`);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Unable to save. Please retry.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <fieldset className="form-boundary" disabled={!hydrated}>
      <form
        method="post"
        className="transaction-form"
        onSubmit={(e) => {
          e.preventDefault();
          void submit(
            e.currentTarget,
            (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'post',
          );
        }}
      >
        <div className="form-main">
          <section className="card stack">
            <div className="card-heading">
              <div>
                <span className="step">01</span>
                <h2>The essentials</h2>
                <p>A few details now. Clear records later.</p>
              </div>
              <span className="badge draft">{replaces ? 'Editing posted entry' : 'Draft'}</span>
            </div>
            <div className="form-grid">
              <label>
                Transaction type
                <select value={kind} onChange={(e) => changeKind(e.target.value as Kind)}>
                  {kinds
                    .filter((k) =>
                      staffRole ? k.value === 'expense' : k.value !== 'staff_payment' || canPayroll,
                    )
                    .map((k) => (
                      <option value={k.value} key={k.value}>
                        {k.label}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Transaction / pay date
                <input type="date" name="date" required defaultValue={initial?.date ?? date} />
              </label>
              <label className="span-two">
                Project
                <select
                  name="project_id"
                  value={projectSelection}
                  onChange={(e) => {
                    setProjectSelection(e.target.value);
                    if (e.target.value === 'new') setNewProjectId(crypto.randomUUID());
                  }}
                  disabled={kind === 'bill_payment'}
                >
                  <option value="">General / business-wide</option>
                  {availableProjects
                    .filter(
                      (project) => project.status === 'active' || project.id === projectSelection,
                    )
                    .map((project) => (
                      <option key={project.id} value={project.id}>
                        {project.name}
                        {project.status === 'archived' ? ' (archived)' : ''}
                      </option>
                    ))}
                  {!staffRole && <option value="new">+ Create new project</option>}
                </select>
              </label>
              {projectSelection === 'new' && (
                <>
                  <label>
                    New project name
                    <input
                      name="project_name"
                      required
                      maxLength={160}
                      placeholder="e.g. Project A"
                    />
                  </label>
                  <label>
                    Project description (optional)
                    <textarea
                      name="project_description"
                      rows={2}
                      maxLength={1000}
                      placeholder="Location, work type, or other useful details"
                    />
                  </label>
                  <p className="field-hint span-two">
                    The project will be created when you save this transaction.
                  </p>
                </>
              )}
              {kind === 'staff_payment' ? (
                <>
                  <label className="span-two">
                    Staff member
                    <select
                      name="staff_id"
                      required
                      value={staffSelection}
                      onChange={(e) => {
                        setStaffSelection(e.target.value);
                        if (e.target.value === 'new') setNewStaffId(crypto.randomUUID());
                      }}
                    >
                      <option value="">Select staff member</option>
                      {staffMembers
                        .filter((person) => person.active)
                        .map((person) => (
                          <option key={person.id} value={person.id}>
                            {person.name}
                            {person.description ? ` · ${person.description}` : ''}
                          </option>
                        ))}
                      <option value="new">+ Add new staff member</option>
                    </select>
                  </label>
                  {staffSelection === 'new' && (
                    <>
                      <label>
                        Staff name
                        <input
                          name="staff_name"
                          required
                          maxLength={160}
                          placeholder="e.g. Joffrey"
                        />
                      </label>
                      <label>
                        Staff description (optional)
                        <textarea
                          name="staff_description"
                          maxLength={500}
                          rows={2}
                          placeholder="e.g. Driver or part-time assistant"
                        />
                      </label>
                      <p className="field-hint span-two">
                        This person will be added to your staff directory when you save the
                        transaction.
                      </p>
                    </>
                  )}
                </>
              ) : (
                <>
                  <label>
                    Payee / customer
                    <input
                      name="payee"
                      defaultValue={initial?.payee ?? ''}
                      maxLength={160}
                      placeholder="Who was this with? (optional)"
                    />
                  </label>
                  <label>
                    Link contact (optional)
                    <select name="contact_id" defaultValue={initial?.contact_id ?? ''}>
                      <option value="">No linked contact</option>
                      {s.contacts.map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              )}
              <label className="span-two">
                Business purpose / description
                <input
                  name="description"
                  maxLength={500}
                  defaultValue={initial?.description ?? ''}
                  placeholder="Optional, e.g. Supplies for this week’s orders"
                />
              </label>
            </div>
          </section>
          <section className="card stack">
            <div className="card-heading">
              <div>
                <span className="step">02</span>
                <h2>
                  {kind === 'staff_payment' ? 'Staff payment breakdown' : 'Amounts & accounts'}
                </h2>
                <p>
                  All amounts in {s.org.currency}. {s.org.precision} decimal places.
                </p>
              </div>
            </div>
            {kind === 'staff_payment' ? (
              <>
                <div className="form-grid">
                  <label>
                    Pay period start
                    <input
                      name="period_start"
                      type="date"
                      required
                      defaultValue={p?.period_start ?? `${date.slice(0, 7)}-01`}
                    />
                  </label>
                  <label>
                    Pay period end
                    <input
                      name="period_end"
                      type="date"
                      required
                      defaultValue={p?.period_end ?? date}
                    />
                  </label>
                  {(
                    ['gross', 'additions', 'reimbursements', 'deductions', 'employer'] as const
                  ).map((key) => (
                    <label key={key}>
                      {
                        {
                          gross: 'Gross pay',
                          additions: 'Additions',
                          reimbursements: 'Reimbursements',
                          deductions: 'Deductions (manual)',
                          employer: 'Employer contributions (manual)',
                        }[key]
                      }
                      <input
                        name={key}
                        inputMode="decimal"
                        required
                        defaultValue={p ? dec(p[key]) : key === 'gross' ? '' : '0'}
                      />
                    </label>
                  ))}
                  <label>
                    Staff expense account
                    <select name="expense_account_id" defaultValue={p?.expense_account_id ?? wages}>
                      {s.accounts
                        .filter((a) => a.type === 'expense')
                        .map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label>
                    Deductions payable account
                    <select
                      name="liability_account_id"
                      defaultValue={p?.liability_account_id ?? liability}
                    >
                      {s.accounts
                        .filter((a) => a.type === 'liability')
                        .map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label className="span-two">
                    Calculation source / note
                    <input
                      name="statutory_note"
                      defaultValue={p?.statutory_note ?? ''}
                      placeholder="Optional: source of manually entered deductions"
                    />
                  </label>
                </div>
                <p className="notice">
                  Net paid = gross + additions + reimbursements − deductions. Employer contributions
                  add to expense and payable, not net pay. No automatic statutory calculations.
                </p>
              </>
            ) : (
              <>
                {kind === 'bill_payment' && (
                  <label>
                    Bill to settle in full
                    <select
                      name="related_id"
                      required
                      defaultValue={initial?.related_id ?? ''}
                      onChange={(e) => {
                        const bill = s.transactions.find((t) => t.id === e.target.value);
                        if (bill) {
                          setProjectSelection(bill.project_id ?? '');
                          setSplits([
                            {
                              account_id: bill.payment_account_id!,
                              amount: dec(bill.amount),
                              side: 'debit',
                              item: '',
                            },
                          ]);
                        }
                      }}
                    >
                      <option value="">Select outstanding bill</option>
                      {s.transactions
                        .filter(
                          (t) =>
                            t.kind === 'bill' &&
                            t.status === 'posted' &&
                            !s.transactions.some(
                              (p) => p.related_id === t.id && p.status === 'posted',
                            ),
                        )
                        .map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.payee} · {t.reference || t.date} ·{' '}
                            {money(t.amount, s.org.currency, s.org.precision)}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
                {splits.map((split, i) => (
                  <div className="split-row" key={i}>
                    <label className="split-item">
                      {splits.length > 1 ? `Item ${i + 1} (optional)` : 'Item (optional)'}
                      <input
                        aria-label={`Item ${i + 1}`}
                        maxLength={160}
                        value={split.item}
                        placeholder="e.g. Cement 50kg × 4"
                        onChange={(e) =>
                          setSplits(
                            splits.map((s, j) => (j === i ? { ...s, item: e.target.value } : s)),
                          )
                        }
                      />
                    </label>
                    <label className="split-account">
                      {kind === 'transfer'
                        ? 'Destination cash/bank account'
                        : kind === 'adjustment'
                          ? 'Journal account'
                          : 'Account / category'}
                      <select
                        aria-label={`Account ${i + 1}`}
                        required
                        value={split.account_id}
                        onChange={(e) =>
                          setSplits(
                            splits.map((s, j) =>
                              j === i ? { ...s, account_id: e.target.value } : s,
                            ),
                          )
                        }
                      >
                        <option value="">Choose an account</option>
                        {splitAccounts
                          .concat(
                            // Keep a previously saved choice visible so it isn't silently dropped.
                            s.accounts.filter(
                              (a) =>
                                a.id === split.account_id &&
                                !splitAccounts.some((x) => x.id === a.id),
                            ),
                          )
                          .map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.code} · {a.name} ({a.type})
                            </option>
                          ))}
                      </select>
                    </label>
                    <label className="split-amount">
                      Amount
                      <input
                        aria-label={`Amount ${i + 1}`}
                        inputMode="decimal"
                        required
                        value={split.amount}
                        placeholder="0.00"
                        onChange={(e) =>
                          setSplits(
                            splits.map((s, j) => (j === i ? { ...s, amount: e.target.value } : s)),
                          )
                        }
                      />
                    </label>
                    {kind === 'adjustment' && (
                      <label className="split-side">
                        Side
                        <select
                          value={split.side}
                          onChange={(e) =>
                            setSplits(
                              splits.map((s, j) =>
                                j === i ? { ...s, side: e.target.value as 'debit' | 'credit' } : s,
                              ),
                            )
                          }
                        >
                          <option value="debit">Debit</option>
                          <option value="credit">Credit</option>
                        </select>
                      </label>
                    )}
                    {splits.length > 1 && (
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={`Remove item ${i + 1}`}
                        onClick={() => setSplits(splits.filter((_, j) => j !== i))}
                      >
                        <Trash2 size={18} />
                      </button>
                    )}
                  </div>
                ))}
                {kind !== 'bill_payment' && (
                  <button
                    type="button"
                    className="text-button"
                    onClick={() =>
                      setSplits([
                        ...splits,
                        {
                          // Items on one receipt usually share a category, so start with the last one.
                          account_id: splits[splits.length - 1]?.account_id ?? '',
                          amount: '',
                          side: 'debit',
                          item: '',
                        },
                      ])
                    }
                  >
                    <Plus size={16} /> Add another item
                  </button>
                )}
                {splits.length > 1 && kind !== 'adjustment' && (
                  <p className="split-total">
                    <span>Receipt total ({splits.length} items)</span>
                    <span>
                      {linesTotal === null
                        ? 'Check the amounts'
                        : money(linesTotal, s.org.currency, s.org.precision)}
                    </span>
                  </p>
                )}
                <p className="field-hint">
                  {kind === 'contribution'
                    ? 'Money the owner puts into the business goes to an owner capital account.'
                    : kind === 'drawing'
                      ? 'Money the owner takes out for personal use goes to an owner drawings account.'
                      : ['expense', 'bill', 'refund'].includes(kind)
                        ? 'Materials and supplies (including extra stuff bought for a project) go to Supplies and purchases. Tools or equipment you will keep using for a long time go to Equipment and capital assets. Pick the project at the top so it counts towards that project.'
                        : 'Only accounts that fit this transaction type are listed.'}
                </p>
              </>
            )}
            {kind !== 'adjustment' && (
              <div className="form-grid">
                <label>
                  {kind === 'bill' ? 'Payable account' : 'Payment account'}
                  <select required value={payment} onChange={(e) => setPayment(e.target.value)}>
                    {(kind === 'bill'
                      ? s.accounts.filter((a) => a.type === 'liability')
                      : cash
                    ).map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </label>
                {kind !== 'bill' && (
                  <label>
                    Payment method
                    <select
                      name="payment_method"
                      defaultValue={initial?.payment_method ?? 'bank_transfer'}
                    >
                      <option value="bank_transfer">Online / bank transfer</option>
                      <option value="cash">Cash</option>
                      <option value="card">Card</option>
                      <option value="other">Other</option>
                    </select>
                  </label>
                )}
                {kind === 'bill' && (
                  <label>
                    Bill due date
                    <input name="due_date" type="date" defaultValue={initial?.due_date ?? ''} />
                  </label>
                )}
              </div>
            )}
          </section>
          <section className="card stack">
            <div className="card-heading">
              <div>
                <span className="step">03</span>
                <h2>Supporting details</h2>
                <p>Give this entry a paper trail.</p>
              </div>
            </div>
            <div className="form-grid">
              <label>
                Reference number
                <input
                  name="reference"
                  maxLength={100}
                  defaultValue={initial?.reference ?? ''}
                  placeholder="Receipt or transfer reference"
                />
              </label>
              <label>
                Tags
                <input
                  name="tags"
                  maxLength={200}
                  defaultValue={initial?.tags ?? ''}
                  placeholder="Comma-separated, optional"
                />
              </label>
              <label className="upload-zone span-two">
                <Paperclip size={23} />
                <strong>
                  {replaces
                    ? 'Attach another receipt (existing receipts are kept)'
                    : 'Attach a receipt or invoice'}
                </strong>
                <span>PDF, JPG, or PNG · Up to 3 MB · Private storage</span>
                <input type="file" name="receipt" accept="application/pdf,image/png,image/jpeg" />
              </label>
              <label className="span-two">
                Notes
                <textarea
                  name="notes"
                  maxLength={2000}
                  rows={3}
                  defaultValue={initial?.notes ?? ''}
                  placeholder="Anything useful to remember"
                />
              </label>
            </div>
            <details>
              <summary>Optional tax information</summary>
              <p className="field-hint">
                Informational only. Tax is already included in split totals; this app does not
                calculate rates, claim input tax, or prepare filings.
              </p>
              <div className="form-grid">
                <label>
                  Included tax amount
                  <input
                    name="tax_amount"
                    inputMode="decimal"
                    defaultValue={initial ? dec(initial.tax_amount) : '0'}
                  />
                </label>
                <label>
                  Tax code
                  <input name="tax_code" maxLength={40} defaultValue={initial?.tax_code ?? ''} />
                </label>
                <label>
                  Tax rate note
                  <input
                    name="tax_rate"
                    maxLength={40}
                    defaultValue={initial?.tax_rate ?? ''}
                    placeholder="Manually supplied, if applicable"
                  />
                </label>
              </div>
            </details>
          </section>
        </div>
        <aside className="card entry-guide">
          <span className="eyebrow">A GOOD ENTRY HAS A STORY</span>
          <h3>Make tomorrow’s books easier.</h3>
          <p>Record what happened, choose the right account, and keep the receipt close.</p>
          <ul>
            <li>
              <Check size={16} /> Exact amounts in {s.org.currency}
            </li>
            <li>
              <Check size={16} /> Balanced double-entry journals
            </li>
            <li>
              <Check size={16} /> Private supporting documents
            </li>
          </ul>
          <div className="tip">
            <strong>Draft or post?</strong>
            <p>
              A draft can be edited. Posting makes the entry part of your reports. A posted entry is
              corrected with a dated reversal and replacement.
            </p>
          </div>
        </aside>
        <div className="save-bar">
          {message && (
            <p role="alert" className="error">
              {message}
            </p>
          )}
          <div>
            <Link href="/transactions" className="text-link">
              Cancel
            </Link>
            {replaces ? (
              <button disabled={busy} value="post">
                <Check size={17} /> {busy ? 'Saving…' : 'Save changes'}
              </button>
            ) : (
              <button disabled={busy} className="secondary" value="draft">
                <Save size={17} />
                {busy ? 'Saving…' : 'Save draft'}
              </button>
            )}
            {!staffRole && !replaces && (
              <button disabled={busy} value="post">
                <Check size={17} /> Save & post
              </button>
            )}
          </div>
        </div>
      </form>
    </fieldset>
  );
}
