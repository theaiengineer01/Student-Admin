import React, { useMemo, useState } from 'react';
import { ShieldCheck, Bell, LogOut, School, CheckCircle2, Layers, CreditCard, Menu, Building2 } from 'lucide-react';
import { School as SchoolType, AppNotification, Student, IdCardRequest, AdminProfile } from '../types';
import { extractBatchMeta, resolveEntrySchoolInfo } from '../utils/importUtils';
import { formatTimeOnly } from '../utils/dateUtils';

interface NavbarProps {
  currentUser: AdminProfile;
  schools: SchoolType[];
  notifications: AppNotification[];
  students?: Student[];
  requests?: IdCardRequest[];
  selectedSchoolId: string | null;
  onSelectSchool: (id: string | null) => void;
  onLogout: () => void;
  onMarkNotificationsRead: () => void;
  onInspectBatchRequests?: (batchId: string) => void;
  onOpenMobileMenu?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  currentUser,
  schools,
  notifications,
  students = [],
  requests = [],
  selectedSchoolId,
  onSelectSchool,
  onLogout,
  onMarkNotificationsRead,
  onInspectBatchRequests,
  onOpenMobileMenu
}) => {
  const [showNotifications, setShowNotifications] = useState(false);
  const unreadCount = notifications.filter(n => !n.read).length;

  const schoolMap = useMemo(() => {
    const map = new Map<string, SchoolType>();
    for (const s of schools) map.set(s.id, s);
    return map;
  }, [schools]);

  return (
    <header className="h-16 bg-[#0F2957] text-white border-b border-blue-900/50 px-4 md:px-6 flex items-center justify-between sticky top-0 z-40 shadow-md">
      <div className="flex items-center space-x-3">
        {onOpenMobileMenu && (
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="md:hidden p-2 rounded-xl bg-blue-900/40 hover:bg-blue-900/80 text-white"
            aria-label="Open menu"
          >
            <Menu className="w-5 h-5" />
          </button>
        )}
        <div className="w-10 h-10 bg-blue-600 rounded-xl flex items-center justify-center shadow-inner border border-blue-400/30 shrink-0">
          <ShieldCheck className="w-6 h-6 text-white" />
        </div>
        <div className="min-w-0">
          <h1 className="font-bold text-base tracking-tight leading-tight truncate">EduID Admin Pro</h1>
          <p className="text-[11px] text-blue-200 hidden sm:block">Central ID Card & School Administration</p>
        </div>
      </div>

      <div className="flex items-center space-x-4">
        {/* School Switcher */}
        <div className="hidden md:flex items-center space-x-2 bg-blue-950/60 border border-blue-800/60 rounded-xl px-3 py-1.5">
          <School className="w-4 h-4 text-blue-300" />
          <select
            value={selectedSchoolId || ''}
            onChange={(e) => onSelectSchool(e.target.value ? e.target.value : null)}
            className="bg-transparent text-xs text-white font-medium focus:outline-none cursor-pointer max-w-[190px] lg:max-w-[260px] truncate"
          >
            <option value="" className="bg-[#0F2957] text-white">All Schools Overview</option>
            {schools.map(s => (
              <option key={s.id} value={s.id} className="bg-[#0F2957] text-white">
                {s.schoolName} ({s.schoolCode})
              </option>
            ))}
          </select>
        </div>

        {/* Notifications Bell */}
        <div className="relative">
          <button
            onClick={() => {
              setShowNotifications(!showNotifications);
              if (!showNotifications && unreadCount > 0) {
                onMarkNotificationsRead();
              }
            }}
            className="w-10 h-10 rounded-xl bg-blue-900/40 hover:bg-blue-900/80 border border-blue-800/50 flex items-center justify-center relative transition"
          >
            <Bell className="w-4 h-4 text-blue-200" />
            {unreadCount > 0 && (
              <span className="absolute -top-1 -right-1 w-5 h-5 bg-red-500 text-white rounded-full text-[10px] font-bold flex items-center justify-center shadow">
                {unreadCount}
              </span>
            )}
          </button>

          {showNotifications && (
            <>
              <div
                className="fixed inset-0 z-40"
                onClick={() => setShowNotifications(false)}
              />
              <div className="absolute right-0 mt-2 w-[min(20rem,calc(100vw-2rem))] bg-white text-slate-800 rounded-2xl shadow-2xl border border-slate-200 z-50 overflow-hidden animate-in">
              <div className="bg-slate-50 px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                <span className="font-semibold text-xs uppercase tracking-wider text-slate-600">Notifications</span>
                <span className="text-[10px] text-blue-600 font-medium">{notifications.length} total</span>
              </div>
              <div className="max-h-80 overflow-y-auto smooth-scroll divide-y divide-slate-100">
                {notifications.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400">No new notifications</div>
                ) : (
                  notifications.map(n => {
                    const meta = extractBatchMeta(n, students, requests);
                    const schoolInfo = resolveEntrySchoolInfo(n, schoolMap, students);
                    if (meta.isBulk) {
                      return (
                        <div key={n.id} className="p-3 bg-blue-50/70 hover:bg-blue-50 transition space-y-1.5">
                          <div className="flex items-start space-x-2">
                            <Layers className="w-4 h-4 text-[#1D4ED8] mt-0.5 shrink-0" />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-1 flex-wrap">
                                <span className="text-[9px] font-bold text-white bg-[#1D4ED8] px-1.5 py-0.5 rounded-full">
                                  BULK IMPORT
                                </span>
                                <span className="text-[9px] text-slate-400">
                                  {formatTimeOnly(n.createdAt)}
                                </span>
                              </div>
                              <p className="text-[10px] font-semibold text-[#0F2957] flex items-center gap-1 mt-1 truncate">
                                <Building2 className="w-3 h-3 text-[#1D4ED8] shrink-0" />
                                <span className="truncate">{schoolInfo.schoolName}</span>
                              </p>
                              <p className="text-xs font-bold text-[#0F2957] mt-0.5">{n.title}</p>
                              <p className="text-[11px] text-slate-600 mt-0.5 leading-snug">
                                {meta.studentCount !== undefined ? `${meta.studentCount} students` : ''}
                                {meta.studentCount !== undefined && meta.classesSummary ? ' • ' : ''}
                                {meta.classesSummary ? meta.classesSummary : ''}
                              </p>
                              {meta.importBatchId && onInspectBatchRequests && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setShowNotifications(false);
                                    onInspectBatchRequests(meta.importBatchId!);
                                  }}
                                  className="mt-1.5 inline-flex items-center space-x-1 text-[10px] font-bold text-white bg-[#0F2957] hover:bg-blue-900 px-2.5 py-1 rounded-lg transition"
                                >
                                  <CreditCard className="w-3 h-3" />
                                  <span>Inspect Pending ({meta.pendingRequestCount})</span>
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    }
                    return (
                      <div key={n.id} className="p-3 hover:bg-slate-50 transition">
                        <div className="flex items-start space-x-2">
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 mt-0.5 shrink-0" />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-[10px] font-bold text-[#1D4ED8] truncate">
                                {schoolInfo.schoolName}
                              </span>
                              <span className="text-[9px] text-slate-400 shrink-0">
                                {formatTimeOnly(n.createdAt)}
                              </span>
                            </div>
                            <p className="text-xs font-semibold text-slate-900">{n.title}</p>
                            <p className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">{n.message}</p>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
              </div>
            </>
          )}
        </div>

        {/* User Profile & Logout */}
        <div className="flex items-center space-x-3 pl-2 border-l border-blue-900/60">
          <div className="w-9 h-9 bg-blue-700 rounded-full flex items-center justify-center font-bold text-xs text-white border border-blue-400/40">
            {currentUser?.email ? currentUser.email.charAt(0).toUpperCase() : 'A'}
          </div>
          <div className="hidden lg:block text-left">
            <p className="text-xs font-semibold text-white leading-none">
              {currentUser?.name || currentUser?.email || 'Verified Admin'}
            </p>
            <p className="text-[10px] text-blue-300 mt-0.5">{currentUser?.role || 'Administrator'}</p>
          </div>
          <button
            onClick={onLogout}
            title="Sign Out"
            className="p-2 rounded-xl text-blue-200 hover:text-white hover:bg-red-500/20 transition"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </header>
  );
};
