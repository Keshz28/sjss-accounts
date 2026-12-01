'use client';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  AreaChart,
  Area,
} from 'recharts';
import { money } from '@/lib/domain/money';
export function Charts({
  data,
  currency,
  precision,
  projectView = false,
}: {
  data: {
    categories: { name: string; value: string }[];
    months: { month: string; income: string; expenses: string; cash: string }[];
  };
  currency: string;
  precision: number;
  projectView?: boolean;
}) {
  const scale = 10 ** precision; // Number conversion is confined to chart geometry; all totals are exact BigInt elsewhere.
  const months = data.months.map((m) => ({
    ...m,
    income: Number(m.income) / scale,
    expenses: Number(m.expenses) / scale,
    cash: Number(m.cash) / scale,
  }));
  const categories = data.categories.map((c) => ({ ...c, amount: Number(c.value) / scale }));
  const any =
    data.categories.length ||
    data.months.some((m) => m.income !== '0' || m.expenses !== '0' || m.cash !== '0');
  if (!any)
    return (
      <div className="card chart-empty">
        <span className="empty-mark">↗</span>
        <h3>Your financial picture starts here</h3>
        <p>
          Post your first transaction to see expense categories, income trends, and cash balances.
          Charts always use your own ledger.
        </p>
      </div>
    );
  return (
    <>
      <div className="chart-grid">
        <section className="card">
          <div className="card-heading">
            <div>
              <h3>Income & expenses</h3>
              <p>Monthly movement · {currency}</p>
            </div>
            <span className="legend">
              <i /> Income <i className="peach" /> Expenses
            </span>
          </div>
          <div
            className="chart"
            role="img"
            aria-label="Monthly income and expense chart. Exact values are in the data table below."
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={months} barGap={5}>
                <CartesianGrid vertical={false} stroke="#e9eeea" />
                <XAxis dataKey="month" axisLine={false} tickLine={false} fontSize={11} />
                <YAxis axisLine={false} tickLine={false} fontSize={11} width={65} />
                <Tooltip />
                <Bar
                  isAnimationActive={false}
                  dataKey="income"
                  fill="#39775d"
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  isAnimationActive={false}
                  dataKey="expenses"
                  fill="#d4b79c"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
        <section className="card">
          <div className="card-heading">
            <div>
              <h3>Expenses by category</h3>
              <p>Selected period · {currency}</p>
            </div>
          </div>
          <div
            className="chart"
            role="img"
            aria-label="Expenses by category. Exact values are in the data table below."
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={categories} layout="vertical">
                <XAxis type="number" fontSize={10} />
                <YAxis type="category" dataKey="name" width={120} fontSize={11} />
                <Tooltip />
                <Bar
                  isAnimationActive={false}
                  dataKey="amount"
                  fill="#80a894"
                  radius={[0, 4, 4, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>
      <section className="card cash-chart">
        <div className="card-heading">
          <div>
            <h3>{projectView ? 'Allocated project cash movement' : 'Cash & bank balance'}</h3>
            <p>
              {projectView ? 'Cumulative allocated movements' : 'Closing balance each month'} ·{' '}
              {currency}
            </p>
          </div>
        </div>
        <div
          className="chart short"
          role="img"
          aria-label={
            projectView
              ? 'Allocated project cash movement trend. Exact values are below.'
              : 'Cash and bank balance trend. Exact values are below.'
          }
        >
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={months}>
              <CartesianGrid vertical={false} stroke="#e9eeea" />
              <XAxis dataKey="month" fontSize={11} />
              <YAxis width={65} fontSize={11} />
              <Tooltip />
              <Area
                isAnimationActive={false}
                dataKey="cash"
                type="linear"
                stroke="#39775d"
                fill="#e1eee6"
                strokeWidth={2}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </section>
      <details className="chart-data">
        <summary>View accessible chart data</summary>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Month</th>
                <th>Income</th>
                <th>Expenses</th>
                <th>{projectView ? 'Allocated cash movement to date' : 'Closing cash/bank'}</th>
              </tr>
            </thead>
            <tbody>
              {data.months.map((m) => (
                <tr key={m.month}>
                  <td>{m.month}</td>
                  <td>{money(m.income, currency, precision)}</td>
                  <td>{money(m.expenses, currency, precision)}</td>
                  <td>{money(m.cash, currency, precision)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <table>
            <thead>
              <tr>
                <th>Expense category</th>
                <th>Amount</th>
              </tr>
            </thead>
            <tbody>
              {data.categories.map((c) => (
                <tr key={c.name}>
                  <td>{c.name}</td>
                  <td>{money(c.value, currency, precision)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}
