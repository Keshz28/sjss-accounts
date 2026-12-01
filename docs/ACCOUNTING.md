# Accounting conventions

## Source documents and journals

A draft stores a source transaction and relational account splits. Staff breakdowns are stored in a separate restricted table. It affects no report. Posting reads the saved source, checks its version, role, accounts, amount, currency, related bill, and period lock, and constructs all journal lines in one database transaction. It appends the audit event in the same transaction.

All journal lines have exactly one positive debit or credit; each entry must contain at least two lines and balance. Account ownership is enforced through composite foreign keys. Monetary input uses decimal strings and is converted to exact integer minor units. Excess precision is an error. Zero-value transactions and negative input are rejected; use the appropriate refund, drawing, credit, or reversal workflow instead.

| Source type          | Debit                                                       | Credit                                                          |
| -------------------- | ----------------------------------------------------------- | --------------------------------------------------------------- |
| Cash/online income   | Cash/bank                                                   | Income                                                          |
| Purchase/expense     | Expense or capital asset splits                             | Cash/bank                                                       |
| Unpaid vendor bill   | Expense or capital asset splits                             | Payable liability                                               |
| Full bill settlement | Original bill’s liability                                   | Cash/bank                                                       |
| Staff payment        | Gross + additions + reimbursements + employer contributions | Net cash paid, plus deductions + employer contributions payable |
| Own-account transfer | Destination cash/bank                                       | Source cash/bank                                                |
| Owner contribution   | Cash/bank                                                   | Equity                                                          |
| Owner drawing        | Equity                                                      | Cash/bank                                                       |
| Supplier refund      | Cash/bank                                                   | Original expense/asset classification selected manually         |
| Customer cash refund | Income                                                      | Cash/bank                                                       |
| Manual adjustment    | Explicit selected debit lines                               | Explicit selected credit lines                                  |

Included tax fields do not add extra lines or increase the amount. They describe tax already included in the selected gross split totals. Recoverable tax needs an explicitly designed and reviewed workflow before implementation.

## Cash and accrual reporting

The ledger is double-entry regardless of report basis. Accrual profit and loss uses income and expense journal lines on their posting dates. Cash profit and loss uses the related cash movements:

- Direct income, expenses, and refunds are recognized when money moves.
- Unpaid bills are excluded. Full bill payments carry the original bill’s expense splits into the payment date. Asset splits remain excluded from profit and loss.
- Manual staff deductions held as liabilities reduce cash-basis staff expense to cash actually paid. Automatic later statutory remittance allocation is outside scope; use the simple all-cash staff-payment flow or obtain reviewed adjusting entries before using manual deductions for statutory payroll.
- Capital purchases, owner contributions/drawings, and transfers are not operating income/expense.
- Noncash adjustments do not affect cash-basis income/expense. Adjustments mixing cash-backed nominal accounts with unrelated asset/liability adjustments are rejected; record separate unambiguous journals.
- Cash recognition here is an internal management-reporting convention, not a claim of tax-return compliance.

A MYR 100 purchase paid by bank debits expense 10,000 sen and credits bank 10,000 sen. A MYR 1,000 equipment purchase debits equipment and credits bank; it reduces cash, but not operating profit. A MYR 200 unpaid bill appears as expense/payable in accrual reports, but enters cash-basis expense only when its full payment is posted.

Balance sheets use all ledger entries through the as-of date, including accumulated income less expenses as current accumulated earnings within equity. No year-end close is fabricated. Trial balance is the net debit or credit balance of every account. Use a reviewed manual opening-balance journal before expecting the cash figure to match an existing business’s bank account.

The monthly expense comparison uses the whole preceding calendar month. A custom partial range is clearly labeled and still compares to that full prior month. Category, vendor, and payment-method sections each describe the same total and must not be summed together.

## Corrections and period locks

Posted sources and journals cannot be overwritten or deleted through the app or authenticated Data API. A reversal creates a separate opposite entry on a selected open date, records a reason, and marks the source reversed. The original remains in reports before the reversal date. A replacement is a new transaction. A reversal cannot predate its source, occur twice, or reverse a bill while an active payment still depends on it.

Matching is a separate reconciliation link; it does not mutate the source status. The UI derives “reconciled” from that link. Reversal of a matched entry requires an owner/admin to unmatch it with a reason first. Closed months reject posting, dated reversals into that month, matching, and unmatching. Reopening requires owner/admin access and an audit reason. Reversing an old closed-period entry into a new open period is allowed and preserves the closed period’s original results.

## Staff-payment arithmetic

`net paid = gross + additions + reimbursements − deductions`

`expense = gross + additions + reimbursements + employer contributions`

`liability = deductions + employer contributions`

Gross and net must both be positive. Every component must be nonnegative and within the supported limit. Employer contributions never reduce employee net pay. Reimbursements currently use the selected staff expense account; more detailed reimbursement categorization should use a separate expense entry. There are no automatic rates or deductions. Staff can be added by name directly while recording a payment, with an optional free-text description. Internal references are generated automatically; the app does not request identity-card numbers, home addresses, bank-account details, nationality, or birth dates.

## Statement reconciliation

CSV amounts are signed: deposits positive, withdrawals negative. Each row is validated before import. The database independently fingerprints normalized date, description, reference, and amount within the selected account. Exact duplicates are skipped and counted, not silently posted. If two real movements are otherwise identical, supply their distinct bank references so both can be represented. Do not manufacture balancing adjustments to force a match.

A link requires the same account and exact signed amount, and each bank/ledger line can be linked only once. The user must check date/reference context. Cross-date matching is allowed for normal settlement timing; both relevant accounting periods must be open. Reconciliation summaries compare selected-period movements. Missing opening balances, incomplete imports, and timing differences remain visible.

## Changes requiring a new reviewed module

Customer invoicing and partial receivable/payable settlement, foreign currencies, inventory costing, depreciation, tax recovery/filing, statutory payroll, and standards-based cash-flow classification need explicit accounting policies, migration design, and new tests. Add them as relational source tables plus balanced posting operations rather than storing business state in a JSON document.

## Project allocation

Projects group financial activity inside one business. Each source transaction has either one project or General, and posting copies that dimension to the entire balanced journal. Reversals use the same project as their originals. Tenant ownership is enforced for project references in both sources and journals. Cash-basis bill settlement inherits its bill’s project, preventing an unpaid bill and its eventual cash expense from appearing in different projects.

All-project totals equal the sum of named projects plus General. Project trial balances remain balanced because complete journals, including their cash/liability counterparts, carry the same project. A project balance sheet describes an allocation from the shared business ledger rather than a separate legal entity or independent bank account. Shared opening balances recorded as General remain General.

Bank statements belong to shared accounts. A project reconciliation report can attribute a statement line only after it has been matched to a project journal line. Unassigned statement lines remain in the business-wide reconciliation workflow; the app never guesses their projects.

Historical records remain General after enabling projects. Draft assignments can be changed with an audit trail; posted assignments require reversal and replacement. Project metadata can be edited or archived through an audited command, while posted journal/source values remain immutable.
