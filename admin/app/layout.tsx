import './globals.css';
import type { Metadata } from 'next';
export const metadata: Metadata = { title: 'FireCall Admin', description: 'BFP Region XII fire station and incident management' };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (<html lang="en"><body className="bg-gray-100 text-gray-800">{children}</body></html>);
}
