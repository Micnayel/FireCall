import Sidebar from '@/components/Sidebar';
export default function PanelLayout({ children }: { children: React.ReactNode }) {
  return (<div className="flex h-[100dvh] overflow-hidden"><Sidebar /><div className="flex-1 min-w-0 h-full overflow-hidden pt-14 md:pt-0">{children}</div></div>);
}
