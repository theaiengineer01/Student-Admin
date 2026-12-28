import React, { useMemo, useState } from 'react';
import { AppNotification, ActivityLog, IdCardRequest, School, Student } from '../types';
import { Bell, Activity, CheckCircle2, Layers, CreditCard, Building2, Search } from 'lucide-react';
import { extractBatchMeta, getImportSourceMeta, resolveEntrySchoolInfo } from '../utils/importUtils';
import { formatDateTime } from '../utils/dateUtils';

interface NotificationsLogsViewProps {
  notifications: AppNotification[];
  logs: ActivityLog[];
  schools: School[];
  students: Student[];
  requests: IdCardRequest[];
  onInspectBatchRequests?: (batchId: string) => void;
}

export const NotificationsLogsView: React.FC<NotificationsLogsViewProps> = ({
  notifications,
  logs,
  schools,
  students,
  requests,
  onInspectBatchRequests
}) => {
  const [selectedSchoolId, setSelectedSchoolId] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const schoolMap = useMemo(() => {
    const map = new Map<string, School>();
    for (const s of schools) map.set(s.id, s);
    return map;
  }, [schools]);

  const filteredNotifications = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return notifications.filter((n) => {
      const info = resolveEntrySchoolInfo(n, schoolMap, students);
      const matchesSchool = selectedSchoolId === 'ALL' || info.schoolId === selectedSchoolId;
      if (!matchesSchool) return false;
      if (!q) return true;
      return (
        info.schoolName.toLowerCase().includes(q) ||
        info.schoolCode.toLowerCase().includes(q) ||
        (n.title || '').toLowerCase().includes(q) ||
        (n.message || '').toLowerCase().includes(q)
      );
    });
  }, [notifications, schoolMap, students, selectedSchoolId, searchQuery]);

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return logs.filter((lg) => {
      const info = resolveEntrySchoolInfo(lg, schoolMap, students);
      const matchesSchool = selectedSchoolId === 'ALL' || info.schoolId === selectedSchoolId;
      if (!matchesSchool) return false;
      if (!q) return true;
      return (
        info.schoolName.toLowerCase().includes(q) ||
        info.schoolCode.toLowerCase().includes(q) ||
        (lg.action || '').toLowerCase().includes(q) ||
        (lg.details || '').toLowerCase().includes(q) ||
        (lg.actor || '').toLowerCase().includes(q)
      );
    });
  }, [logs, schoolMap, students, selectedSchoolId, searchQuery]);

  return (
    <div className="space-y-6 animate-in">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 tracking-tight">Notifications & Audit Logs</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Track school-by-school activity, Teacher App uploads, and admin review notifications in real time.
          </p>
        </div>

        {/* School Filter + Search */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 sm:flex-none sm:w-56">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search school or action..."
              className="w-full pl-8 pr-3 py-2 bg-white border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
            />
          </div>

          <div className="flex items-center space-x-1.5 bg-white border border-slate-200 px-3 py-1.5 rounded-xl text-xs shadow-xs">
            <Building2 className="w-3.5 h-3.5 text-[#1D4ED8] shrink-0" />
            <span className="text-slate-500 font-medium">School:</span>
            <select
              value={selectedSchoolId}
              onChange={(e) => setSelectedSchoolId(e.target.value)}
              className="bg-transparent font-bold text-slate-800 focus:outline-none cursor-pointer max-w-[200px]"
            >
              <option value="ALL">All Schools ({schools.length})</option>
              {schools.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.schoolName} ({s.schoolCode})
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Notifications */}
        <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm space-y-4 min-w-0">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center space-x-2">
              <Bell className="w-4 h-4 text-blue-600" />
              <span>System Notifications ({filteredNotifications.length})</span>
            </h3>
          </div>

          <div className="space-y-3 max-h-[540px] overflow-y-auto smooth-scroll pr-1">
            {filteredNotifications.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-6">No notifications match this filter.</p>
            ) : (
              filteredNotifications.map((n) => {
                const meta = extractBatchMeta(n, students, requests);
                const schoolInfo = resolveEntrySchoolInfo(n, schoolMap, students);

                if (meta.isBulk) {
                  const sourceMeta = meta.importSource ? getImportSourceMeta(meta.importSource) : null;
                  return (
                    <div
                      key={n.id}
                      className="p-4 bg-blue-50/70 rounded-xl border border-blue-200 shadow-xs space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="inline-flex items-center space-x-1 text-[10px] font-bold text-[#0F2957] bg-white px-2.5 py-0.5 rounded-full border border-blue-200">
                            <Building2 className="w-3 h-3 text-[#1D4ED8]" />
                            <span>
                              {schoolInfo.schoolName}
                              {schoolInfo.schoolCode ? ` (${schoolInfo.schoolCode})` : ''}
                            </span>
                          </span>
                          <span className="inline-flex items-center space-x-1 text-[10px] font-bold text-white bg-[#1D4ED8] px-2.5 py-0.5 rounded-full">
                            <Layers className="w-3 h-3" />
                            <span>BULK IMPORT</span>
                          </span>
                          {sourceMeta && (
                            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${sourceMeta.badgeClass}`}>
                              {sourceMeta.label}
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] text-slate-500 shrink-0">
                          {formatDateTime(n.createdAt)}
                        </span>
                      </div>

                      <div>
                        <p className="text-xs font-bold text-[#0F2957]">{n.title}</p>
                        <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">{n.message}</p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        {meta.studentCount !== undefined && (
                          <span className="font-bold text-[#0F2957] bg-white px-2.5 py-0.5 rounded-md border border-blue-200">
                            {meta.studentCount} {meta.studentCount === 1 ? 'Student' : 'Students'}
                          </span>
                        )}
                        {meta.classesSummary && (
                          <span className="font-medium text-blue-800 bg-white/80 px-2.5 py-0.5 rounded-md border border-blue-100">
                            Classes: {meta.classesSummary}
                          </span>
                        )}
                        {meta.importBatchId && (
                          <span className="font-mono text-[10px] text-slate-600 bg-white/80 px-2 py-0.5 rounded-md border border-slate-200">
                            {meta.importBatchId}
                          </span>
                        )}
                      </div>

                      {meta.importBatchId && onInspectBatchRequests && (
                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={() => onInspectBatchRequests(meta.importBatchId!)}
                            className="inline-flex items-center space-x-1.5 px-3 py-1.5 bg-[#0F2957] hover:bg-blue-900 text-white rounded-xl text-[11px] font-semibold transition shadow-xs"
                          >
                            <CreditCard className="w-3.5 h-3.5" />
                            <span>Inspect Pending ID Card Requests ({meta.pendingRequestCount})</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                }

                return (
                  <div key={n.id} className="p-3.5 bg-slate-50 rounded-xl border border-slate-100 hover:bg-slate-100/60 transition space-y-1.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="inline-flex items-center space-x-1 text-[10px] font-bold text-[#0F2957] bg-white px-2 py-0.5 rounded-full border border-slate-200">
                        <Building2 className="w-3 h-3 text-[#1D4ED8]" />
                        <span>
                          {schoolInfo.schoolName}
                          {schoolInfo.schoolCode ? ` (${schoolInfo.schoolCode})` : ''}
                        </span>
                      </span>
                      <span className="text-[10px] text-slate-400">
                        {formatDateTime(n.createdAt)}
                      </span>
                    </div>
                    <div className="flex items-start space-x-2.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-500 mt-0.5 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900">{n.title}</p>
                        <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">{n.message}</p>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Activity Logs */}
        <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm space-y-4 min-w-0">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center space-x-2">
              <Activity className="w-4 h-4 text-indigo-600" />
              <span>Activity Audit Trail ({filteredLogs.length})</span>
            </h3>
          </div>

          <div className="space-y-3 max-h-[540px] overflow-y-auto smooth-scroll pr-1">
            {filteredLogs.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-6">No activity logs match this filter.</p>
            ) : (
              filteredLogs.map((lg) => {
                const meta = extractBatchMeta(lg, students, requests);
                const schoolInfo = resolveEntrySchoolInfo(lg, schoolMap, students);

                if (meta.isBulk) {
                  const sourceMeta = meta.importSource ? getImportSourceMeta(meta.importSource) : null;
                  return (
                    <div
                      key={lg.id}
                      className="p-4 bg-blue-50/70 rounded-xl border border-blue-200 shadow-xs space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="inline-flex items-center space-x-1 text-[10px] font-bold text-[#0F2957] bg-white px-2.5 py-0.5 rounded-full border border-blue-200">
                            <Building2 className="w-3 h-3 text-[#1D4ED8]" />
                            <span>
                              {schoolInfo.schoolName}
                              {schoolInfo.schoolCode ? ` (${schoolInfo.schoolCode})` : ''}
                            </span>
                          </span>
                          <span className="inline-flex items-center space-x-1 text-[10px] font-bold text-white bg-[#1D4ED8] px-2.5 py-0.5 rounded-full">
                            <Layers className="w-3 h-3" />
                            <span>BULK IMPORT</span>
                          </span>
                          {sourceMeta && (
                            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${sourceMeta.badgeClass}`}>
                              {sourceMeta.label}
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] text-slate-500 shrink-0">
                          {formatDateTime(lg.timestamp)}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        {meta.studentCount !== undefined && (
                          <span className="font-bold text-[#0F2957] bg-white px-2.5 py-0.5 rounded-md border border-blue-200">
                            {meta.studentCount} {meta.studentCount === 1 ? 'Student' : 'Students'}
                          </span>
                        )}
                        {meta.classesSummary && (
                          <span className="font-medium text-blue-800 bg-white/80 px-2.5 py-0.5 rounded-md border border-blue-100">
                            Classes: {meta.classesSummary}
                          </span>
                        )}
                        {meta.importBatchId && (
                          <span className="font-mono text-[10px] text-slate-600 bg-white/80 px-2 py-0.5 rounded-md border border-slate-200">
                            {meta.importBatchId}
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-slate-600 leading-relaxed">{lg.details}</p>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <span className="text-[10px] text-blue-700 font-semibold">Actor: {lg.actor}</span>
                        {meta.importBatchId && onInspectBatchRequests && (
                          <button
                            type="button"
                            onClick={() => onInspectBatchRequests(meta.importBatchId!)}
                            className="inline-flex items-center space-x-1.5 px-3 py-1.5 bg-[#0F2957] hover:bg-blue-900 text-white rounded-xl text-[11px] font-semibold transition shadow-xs"
                          >
                            <CreditCard className="w-3.5 h-3.5" />
                            <span>Inspect Pending ID Card Requests ({meta.pendingRequestCount})</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                }

                return (
                  <div key={lg.id} className="p-3.5 bg-slate-50 rounded-xl border border-slate-100 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="inline-flex items-center space-x-1 text-[10px] font-bold text-[#0F2957] bg-white px-2 py-0.5 rounded-full border border-slate-200">
                        <Building2 className="w-3 h-3 text-[#1D4ED8]" />
                        <span>
                          {schoolInfo.schoolName}
                          {schoolInfo.schoolCode ? ` (${schoolInfo.schoolCode})` : ''}
                        </span>
                      </span>
                      <span className="text-[10px] text-slate-400">
                        {formatDateTime(lg.timestamp)}
                      </span>
                    </div>
                    <p className="text-xs font-bold text-slate-900">{lg.action}</p>
                    <p className="text-xs text-slate-600 leading-relaxed">{lg.details}</p>
                    <span className="text-[10px] text-blue-600 font-semibold block pt-0.5">Actor: {lg.actor}</span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
