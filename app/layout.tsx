import type { Metadata } from 'next';
import './globals.css';
export const metadata: Metadata = {
  title: { default: 'SJSS Accounts', template: '%s · SJSS Accounts' },
  description: 'Everyday bookkeeping, with a dependable double-entry ledger.',
  robots: { index: false, follow: false },
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <noscript>
          <p className="notice">
            JavaScript is required to safely enter transactions and use this workspace.
          </p>
        </noscript>
        {children}
      </body>
    </html>
  );
}
