'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { CheckCircle2, CircleAlert, Info, X, type LucideIcon } from 'lucide-react';

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'quiet' | 'danger';
};

export function Button({ variant = 'primary', className = '', ...props }: ButtonProps) {
  const variants = {
    primary: 'bg-brand-500 text-ink hover:bg-brand-400',
    secondary: 'border border-line bg-white text-ink hover:bg-soft',
    quiet: 'bg-transparent text-ink hover:bg-soft',
    danger: 'bg-red-700 text-white hover:bg-red-800',
  };
  return (
    <button
      {...props}
      className={`inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-4 font-bold transition disabled:cursor-not-allowed disabled:opacity-50 ${variants[variant]} ${className}`}
    />
  );
}

export function Card({
  className = '',
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return <div {...props} className={`rounded-2xl border border-line bg-white p-5 shadow-sm ${className}`} />;
}

const STATUS_STYLES: Record<string, string> = {
  paid: 'bg-blue-50 text-blue-800',
  accepted: 'bg-blue-50 text-blue-800',
  preparing: 'bg-amber-50 text-amber-900',
  ready_for_pickup: 'bg-violet-50 text-violet-900',
  rider_assigned: 'bg-indigo-50 text-indigo-900',
  picked_up: 'bg-indigo-50 text-indigo-900',
  in_transit: 'bg-indigo-50 text-indigo-900',
  delivered: 'bg-green-50 text-green-800',
  approved: 'bg-green-50 text-green-800',
  pending: 'bg-amber-50 text-amber-900',
  cancelled: 'bg-neutral-100 text-neutral-700',
  rejected: 'bg-red-50 text-red-800',
  failed: 'bg-red-50 text-red-800',
};

export function StatusChip({ status }: { status: string }) {
  const label = status.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
  return (
    <span className={`inline-flex min-h-7 items-center rounded-full px-3 text-xs font-bold ${STATUS_STYLES[status] || 'bg-neutral-100 text-neutral-700'}`}>
      {label}
    </span>
  );
}

export interface BottomNavItem {
  label: string;
  href: string;
  icon: LucideIcon;
}

export function BottomNav({ items }: { items: BottomNavItem[] }) {
  const pathname = usePathname();
  return (
    <nav aria-label="App navigation" className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_24px_rgba(0,0,0,.08)] backdrop-blur md:hidden">
      <ul className={`mx-auto grid max-w-xl list-none p-1 ${items.length === 3 ? 'grid-cols-3' : 'grid-cols-4'}`}>
        {items.map(({ label, href, icon: Icon }) => {
          const active = pathname === href || (href !== '/merchant' && href !== '/rider' && pathname.startsWith(`${href}/`));
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-lg text-[11px] font-semibold no-underline ${active ? 'text-brand-700' : 'text-neutral-600'}`}
              >
                <Icon size={19} aria-hidden="true" />
                <span>{label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function TopBar({
  title,
  children,
}: {
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <header className="flex min-h-14 items-center justify-between gap-3 border-b border-line bg-white px-4 py-2">
      <h1 className="m-0 text-lg font-bold">{title}</h1>
      {children}
    </header>
  );
}

export function Sheet({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end bg-black/40 sm:items-center sm:justify-center" onMouseDown={onClose}>
      <section
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="max-h-[85dvh] w-full overflow-y-auto rounded-t-2xl bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:max-w-lg sm:rounded-2xl"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="m-0 text-lg font-bold">{title}</h2>
          <Button type="button" variant="quiet" className="w-12 px-0" aria-label="Close" onClick={onClose}><X size={20} /></Button>
        </div>
        {children}
      </section>
    </div>
  );
}

export function Toast({
  message,
  variant = 'info',
}: {
  message: string;
  variant?: 'success' | 'error' | 'info';
}) {
  const Icon = variant === 'success' ? CheckCircle2 : variant === 'error' ? CircleAlert : Info;
  const colors = variant === 'success'
    ? 'border-green-200 bg-green-50 text-green-900'
    : variant === 'error'
      ? 'border-red-200 bg-red-50 text-red-900'
      : 'border-blue-200 bg-blue-50 text-blue-900';
  return <div role="status" className={`flex min-h-12 items-center gap-2 rounded-xl border p-3 text-sm font-medium ${colors}`}><Icon size={18} />{message}</div>;
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <div aria-hidden="true" className={`animate-pulse rounded-lg bg-neutral-200 ${className}`} />;
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return <Card className="mx-auto max-w-lg text-center"><h2 className="text-xl">{title}</h2><p className="mt-2 text-sm text-neutral-600">{description}</p>{action && <div className="mt-5">{action}</div>}</Card>;
}

export function ErrorState({
  title = 'Something went wrong',
  description,
  onRetry,
}: {
  title?: string;
  description: string;
  onRetry?: () => void;
}) {
  return (
    <Card role="alert" className="mx-auto max-w-lg">
      <h2 className="text-xl">{title}</h2>
      <p className="mt-2 text-sm text-neutral-600">{description}</p>
      {onRetry && <Button type="button" className="mt-4" onClick={onRetry}>Try again</Button>}
    </Card>
  );
}

export function Stepper({
  steps,
  activeIndex,
}: {
  steps: string[];
  activeIndex: number;
}) {
  return (
    <ol className="grid list-none gap-3 p-0 sm:grid-cols-2">
      {steps.map((step, index) => (
        <li key={step} aria-current={index === activeIndex ? 'step' : undefined} className={`flex min-h-12 items-center gap-3 rounded-xl border p-3 ${index === activeIndex ? 'border-brand-500 bg-brand-50' : index < activeIndex ? 'border-green-200 bg-green-50' : 'border-line bg-white'}`}>
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white text-sm font-bold">{index + 1}</span>
          <span className="text-sm font-semibold">{step}</span>
        </li>
      ))}
    </ol>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-8 w-14 flex-none items-center rounded-full p-1 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 ${checked ? 'bg-brand-700' : 'bg-neutral-500'} disabled:cursor-not-allowed disabled:opacity-50`}
    >
      <span className={`h-6 w-6 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-6' : 'translate-x-0'}`} />
    </button>
  );
}
