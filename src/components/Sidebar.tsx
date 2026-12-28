import React from 'react';
import { LayoutDashboard, School, Users, CreditCard, Palette, Bell, Settings, X } from 'lucide-react';
import { firebaseConfig } from '../firebase';

interface SidebarProps {
  currentTab: string;
  onSelectTab: (tab: string) => void;
  pendingRequestsCount: number;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  currentTab,
  onSelectTab,
  pendingRequestsCount,
  mobileOpen = false,
  onCloseMobile
}) => {
  const menuItems = [
    { id: 'dashboard', label: 'Dashboard Overview', icon: LayoutDashboard },
    { id: 'schools', label: 'School Management', icon: School },
    { id: 'students', label: 'Student Workspace', icon: Users },
    { id: 'requests', label: 'ID Card Requests', icon: CreditCard, badge: pendingRequestsCount },
    { id: 'designer', label: 'ID Card Template Designer', icon: Palette },
    { id: 'logs', label: 'Notifications & Audit Logs', icon: Bell },
    { id: 'settings', label: 'Admin Settings & Reset', icon: Settings },
  ];

  const handleSelect = (id: string) => {
    onSelectTab(id);
    if (onCloseMobile) onCloseMobile();
  };

  const navContent = (
    <div className="flex flex-col justify-between h-full py-6 px-4 select-none">
      <div className="space-y-6">
        <div className="px-3 flex items-center justify-between">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Navigation</span>
          {mobileOpen && onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              className="md:hidden p-1 text-slate-500 hover:text-slate-900 rounded-lg"
              aria-label="Close navigation"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <nav className="space-y-1.5">
          {menuItems.map((item) => {
            const Icon = item.icon;
            const isActive = currentTab === item.id || (currentTab === 'workspace' && item.id === 'students');
            return (
              <button
                key={item.id}
                onClick={() => handleSelect(item.id)}
                className={`w-full flex items-center justify-between px-3.5 py-3 rounded-xl text-xs font-semibold transition ${
                  isActive
                    ? 'bg-[#0F2957] text-white shadow-md shadow-blue-900/15'
                    : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900'
                }`}
              >
                <div className="flex items-center space-x-3">
                  <Icon className={`w-4 h-4 ${isActive ? 'text-blue-300' : 'text-slate-500'}`} />
                  <span>{item.label}</span>
                </div>
                {item.badge !== undefined && item.badge > 0 && (
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                    isActive ? 'bg-blue-600 text-white' : 'bg-red-100 text-red-600'
                  }`}>
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200/60 text-center">
        <div className="w-8 h-8 bg-blue-100 text-blue-700 rounded-xl flex items-center justify-center mx-auto mb-2 font-bold text-xs">
          ID
        </div>
        <p className="text-xs font-bold text-slate-900 truncate">{firebaseConfig.projectId}</p>
        <p className="text-[10px] text-slate-500 mt-0.5">Live Firestore Sync</p>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Sidebar */}
      <aside className="w-64 bg-white border-r border-slate-200 shrink-0 hidden md:flex flex-col">
        {navContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div className="fixed inset-0 bg-[#0F2957]/60" onClick={onCloseMobile} />
          <aside className="relative w-72 max-w-[85vw] bg-white h-full shadow-2xl z-10 flex flex-col">
            {navContent}
          </aside>
        </div>
      )}
    </>
  );
};
