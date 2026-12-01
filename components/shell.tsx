'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  BookOpenCheck,
  LayoutDashboard,
  ArrowLeftRight,
  ChartNoAxesCombined,
  Users,
  Landmark,
  BookOpen,
  Settings,
  LogOut,
  Plus,
  ShieldCheck,
  FolderKanban,
} from 'lucide-react';
import { signOut } from '@/lib/server/auth-actions';
import type { Organization, Membership } from '@/lib/domain/types';
export function Shell({
  org,
  membership,
  email,
  children,
}: {
  org: Organization;
  membership: Membership;
  email: string;
  children: React.ReactNode;
}) {
  const path = usePathname();
  const staff = membership.role === 'staff';
  const payroll = ['owner', 'admin'].includes(membership.role) || membership.payroll_access;
  const nav = [
    { href: '/', label: 'Overview', icon: LayoutDashboard, show: !staff },
    { href: '/projects', label: 'Projects', icon: FolderKanban, show: !staff },
    { href: '/transactions', label: 'Transactions', icon: ArrowLeftRight, show: true },
    { href: '/reports', label: 'Reports', icon: ChartNoAxesCombined, show: !staff },
    { href: '/reconcile', label: 'Reconciliation', icon: Landmark, show: !staff },
    { href: '/people', label: payroll ? 'People & staff' : 'Contacts', icon: Users, show: !staff },
    { href: '/accounts', label: 'Chart of accounts', icon: BookOpen, show: !staff },
    {
      href: '/settings',
      label: 'Settings & audit',
      icon: Settings,
      show: ['owner', 'admin'].includes(membership.role),
    },
  ];
  return (
    <div className="app-shell">
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <aside className="sidebar">
        <Link href="/" className="brand">
          <BookOpenCheck /> SJSS <span>ACCOUNTS</span>
        </Link>
        <div className="business">
          <span className="business-avatar">{org.name.slice(0, 2).toUpperCase()}</span>
          <div>
            <strong>{org.name}</strong>
            <small>
              {org.currency} · {org.basis} basis
            </small>
          </div>
        </div>
        <span className="nav-label">WORKSPACE</span>
        <nav aria-label="Main navigation">
          {nav
            .filter((n) => n.show)
            .map((n) => (
              <Link
                key={n.href}
                href={n.href}
                className={
                  (n.href === '/' ? path === '/' : path.startsWith(n.href)) ? 'active' : ''
                }
              >
                <n.icon size={19} />
                {n.label}
              </Link>
            ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="trust">
            <ShieldCheck size={20} />
            <div>
              <strong>Every entry accounted for</strong>
              <small>Balanced. Private. Traceable.</small>
            </div>
          </div>
          <div className="user-row">
            <span className="avatar">{email.slice(0, 1).toUpperCase()}</span>
            <div>
              <strong>{email.split('@')[0]}</strong>
              <small>{membership.role}</small>
            </div>
            <form action={signOut}>
              <button aria-label="Sign out" className="icon-button">
                <LogOut size={18} />
              </button>
            </form>
          </div>
        </div>
      </aside>
      <div className="main-wrap">
        <header className="topbar">
          <div>
            <span className="muted">Workspace</span>
            <span className="crumb">/</span>
            <strong>
              {nav.find((n) => (n.href === '/' ? path === '/' : path.startsWith(n.href)))?.label ??
                'Transaction'}
            </strong>
          </div>
          <div className="button-group">
            <Link href="/transactions/new" className="button small-button">
              <Plus size={17} /> Add transaction
            </Link>
            <form action={signOut} className="mobile-signout">
              <button aria-label="Sign out" className="icon-button">
                <LogOut size={18} />
              </button>
            </form>
          </div>
        </header>
        <main id="main" className="main-content">
          {!org.confirmed && (
            <div className="notice">
              Business setup is unconfirmed. Malaysia, MYR, and cash basis are selected. An owner
              can review settings before using this as the official books.
            </div>
          )}
          {children}
        </main>
        <footer className="app-footer">
          SJSS Accounts <span>Built around your everyday business.</span>
        </footer>
      </div>
    </div>
  );
}
