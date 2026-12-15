import type { ReactNode } from 'react';
import { statusLabel } from '@/services/admin';

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`bg-white rounded-2xl shadow-sm border border-gray-200 ${className}`}>{children}</div>;
}

export function Stat({ label, value, hint, tone = 'gray' }: { label: string; value: ReactNode; hint?: string; tone?: 'gray' | 'red' | 'amber' | 'green' | 'blue' }) {
  const tones: Record<string, string> = {
    gray: 'text-gray-800',
    red: 'text-red-600',
    amber: 'text-amber-600',
    green: 'text-emerald-600',
    blue: 'text-blue-600',
  };
  return (
    <Card className="p-4">
      <p className="text-[11px] font-bold uppercase tracking-wide text-gray-500">{label}</p>
      <p className={`text-3xl font-black mt-1 ${tones[tone]}`}>{value}</p>
      {hint && <p className="text-xs text-gray-500 mt-1">{hint}</p>}
    </Card>
  );
}

const STATUS_TONES: Record<string, string> = {
  received: 'bg-amber-100 text-amber-800',
  verified: 'bg-sky-100 text-sky-800',
  station_assigned: 'bg-indigo-100 text-indigo-800',
  dispatched: 'bg-blue-100 text-blue-800',
  on_scene: 'bg-orange-100 text-orange-800',
  resolved: 'bg-emerald-100 text-emerald-800',
  false_alarm: 'bg-gray-200 text-gray-700',
  cancelled: 'bg-red-100 text-red-700',
  pending: 'bg-amber-100 text-amber-800',
  accepted: 'bg-sky-100 text-sky-800',
  declined: 'bg-red-100 text-red-700',
  en_route: 'bg-blue-100 text-blue-800',
  completed: 'bg-emerald-100 text-emerald-800',
  available: 'bg-emerald-100 text-emerald-800',
  limited: 'bg-amber-100 text-amber-800',
  unavailable: 'bg-red-100 text-red-700',
  off_duty: 'bg-gray-200 text-gray-700',
};

export function Badge({ status, children }: { status?: string; children?: ReactNode }) {
  const key = status ?? '';
  return (
    <span className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-bold ${STATUS_TONES[key] ?? 'bg-gray-100 text-gray-700'}`}>
      {children ?? statusLabel(key)}
    </span>
  );
}

export function ErrorBanner({ message }: { message: string | null }) {
  if (!message) return null;
  return <div className="rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3">{message}</div>;
}

export function Notice({ message }: { message: string | null }) {
  if (!message) return null;
  return <div className="rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm px-4 py-3">{message}</div>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="text-sm text-gray-500 py-8 text-center">{children}</div>;
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="block text-[11px] font-bold uppercase tracking-wide text-gray-500 mb-1">{label}</span>
      {children}
    </label>
  );
}

export const inputClass = 'w-full border border-gray-300 rounded-lg p-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-red-200';

export function Button({
  children, onClick, disabled, variant = 'primary', type = 'button', className = '',
}: {
  children: ReactNode; onClick?: () => void; disabled?: boolean;
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost'; type?: 'button' | 'submit'; className?: string;
}) {
  const styles: Record<string, string> = {
    primary: 'bg-red-600 text-white hover:bg-red-700 disabled:bg-red-300',
    secondary: 'bg-gray-800 text-white hover:bg-gray-900 disabled:bg-gray-400',
    danger: 'bg-white text-red-600 border border-red-300 hover:bg-red-50 disabled:text-red-300',
    ghost: 'bg-white text-gray-700 border border-gray-300 hover:bg-gray-50 disabled:text-gray-400',
  };
  return (
    <button type={type} onClick={onClick} disabled={disabled}
      className={`rounded-lg px-3.5 py-2 min-h-[36px] text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-300 ${styles[variant]} ${className}`}>
      {children}
    </button>
  );
}
