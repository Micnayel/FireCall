import Sidebar from '@/components/Sidebar';
export default function PanelLayout({ children }: { children: React.ReactNode }) {
  return (<div className="flex"><Sidebar /><div className="flex-1 min-w-0 pt-14 md:pt-0">{children}</div></div>);
}
