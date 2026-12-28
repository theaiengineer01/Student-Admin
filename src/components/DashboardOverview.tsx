import React, { useMemo } from 'react';
import { School, Users, CreditCard, CheckCircle2, Clock, XCircle, Printer, ArrowUpRight, Activity, Layers, UserCheck, Building2 } from 'lucide-react';
import { School as SchoolType, Student, Teacher, IdCardRequest, ActivityLog } from '../types';
import { extractBatchMeta, getImportSourceMeta, resolveEntrySchoolInfo } from '../utils/importUtils';
import { formatTimeOnly } from '../utils/dateUtils';
import { firebaseConfig } from '../firebase';

interface DashboardOverviewProps {
  schools: SchoolType[];
  teachers: Teacher[];
  students: Student[];
  requests: IdCardRequest[];
  logs: ActivityLog[];
  onNavigateTab: (tab: string) => void;
  onSelectSchool: (id: string) => void;
  onInspectBatchRequests?: (batchId: string) => void;
}

export const DashboardOverview: React.FC<DashboardOverviewProps> = ({
  schools,
  teachers,
  students,
  requests,
  logs,
  onNavigateTab,
  onSelectSchool,
  onInspectBatchRequests
}) => {
  const totalSchools = schools.length;
  const activeSchools = schools.filter(s => s.status === 'Active').length;
  const totalTeachers = teachers.length;
  const totalStudents = students.filter(s => !s.archived).length;
  const totalCards = requests.length;

  const acceptedCount = requests.filter(r => r.status === 'Accepted').length;
  const pendingCount = requests.filter(r => r.status === 'Pending').length;
  const rejectedCount = requests.filter(r => r.status === 'Rejected').length;
  const generatedCount = requests.filter(r => r.status === 'Generated').length;

  const { studentCounts, teacherCounts, schoolMap } = useMemo(() => {
    const stuMap = new Map<string, number>();
    for (const s of students) {
      if (!s.archived) stuMap.set(s.schoolId, (stuMap.get(s.schoolId) || 0) + 1);
    }
    const teaMap = new Map<string, number>();
    for (const t of teachers) {
      teaMap.set(t.schoolId, (teaMap.get(t.schoolId) || 0) + 1);
    }
    const schMap = new Map<string, SchoolType>();
    for (const s of schools) schMap.set(s.id, s);
    return { studentCounts: stuMap, teacherCounts: teaMap, schoolMap: schMap };
  }, [schools, students, teachers]);

  return (
    <div className="space-y-6 animate-in">
      {/* Welcome Banner */}
      <div className="bg-gradient-to-r from-[#0F2957] to-[#1D4ED8] rounded-2xl p-6 md:p-8 text-white shadow-xl relative overflow-hidden flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
        <div className="absolute right-0 top-0 w-96 h-96 bg-white/5 rounded-full blur-2xl pointer-events-none" />
        <div className="relative z-10 space-y-2 max-w-xl">
          <span className="bg-blue-600/60 text-blue-100 text-[10px] font-bold px-3 py-1 rounded-full uppercase tracking-wider border border-blue-400/30">
            Live Firestore • {firebaseConfig.projectId}
          </span>
          <h2 className="text-2xl md:text-3xl font-extrabold tracking-tight">School ID Card Management Panel</h2>
          <p className="text-blue-100 text-xs md:text-sm leading-relaxed">
            Real-time multi-school administration synced directly with the Teacher App (com.idcard.in). All counts below reflect live Firestore documents.
          </p>
        </div>
        <div className="relative z-10 flex flex-wrap gap-3">
          <button
            onClick={() => onNavigateTab('schools')}
            className="bg-white text-[#0F2957] hover:bg-blue-50 font-bold px-5 py-2.5 rounded-xl text-xs shadow-lg transition flex items-center space-x-2"
          >
            <School className="w-4 h-4 text-blue-600" />
            <span>Manage Schools</span>
          </button>
          <button
            onClick={() => onNavigateTab('requests')}
            className="bg-blue-600 hover:bg-blue-700 text-white font-bold px-5 py-2.5 rounded-xl text-xs shadow-lg transition flex items-center space-x-2 border border-blue-400/30"
          >
            <CreditCard className="w-4 h-4" />
            <span>ID Card Requests ({pendingCount})</span>
          </button>
        </div>
      </div>

      {/* Live Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm hover:shadow-md transition">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Total Schools</span>
            <div className="w-9 h-9 bg-blue-50 text-[#1D4ED8] rounded-xl flex items-center justify-center">
              <School className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-4 flex items-baseline justify-between gap-2">
            <span className="text-3xl font-extrabold text-slate-900">{totalSchools}</span>
            <span className="text-[11px] font-medium text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md">
              {activeSchools} Active
            </span>
          </div>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm hover:shadow-md transition">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Total Teachers</span>
            <div className="w-9 h-9 bg-cyan-50 text-cyan-700 rounded-xl flex items-center justify-center">
              <UserCheck className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-4 flex items-baseline justify-between gap-2">
            <span className="text-3xl font-extrabold text-slate-900">{totalTeachers}</span>
            <span className="text-[11px] font-medium text-slate-500">Registered</span>
          </div>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm hover:shadow-md transition">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Total Students</span>
            <div className="w-9 h-9 bg-indigo-50 text-indigo-600 rounded-xl flex items-center justify-center">
              <Users className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-4 flex items-baseline justify-between gap-2">
            <span className="text-3xl font-extrabold text-slate-900">{totalStudents}</span>
            <span className="text-[11px] font-medium text-slate-500">Active records</span>
          </div>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm hover:shadow-md transition">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">ID Card Requests</span>
            <div className="w-9 h-9 bg-amber-50 text-amber-600 rounded-xl flex items-center justify-center">
              <CreditCard className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-4 flex items-baseline justify-between gap-2">
            <span className="text-3xl font-extrabold text-slate-900">{totalCards}</span>
            <span className="text-[11px] font-medium text-amber-700 bg-amber-50 px-2 py-0.5 rounded-md">
              {pendingCount} Pending
            </span>
          </div>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm hover:shadow-md transition">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Generated Cards</span>
            <div className="w-9 h-9 bg-emerald-50 text-emerald-600 rounded-xl flex items-center justify-center">
              <Printer className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-4 flex items-baseline justify-between gap-2">
            <span className="text-3xl font-extrabold text-slate-900">{generatedCount}</span>
            <span className="text-[11px] font-medium text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md">
              Completed
            </span>
          </div>
        </div>
      </div>

      {/* ID Cards Breakdown */}
      <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm">
        <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider mb-4">ID Card Workflow Status Breakdown</h3>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="p-4 bg-amber-50/60 border border-amber-200 rounded-xl flex items-center space-x-3">
            <div className="w-8 h-8 bg-amber-500 text-white rounded-lg flex items-center justify-center">
              <Clock className="w-4 h-4" />
            </div>
            <div>
              <p className="text-[11px] font-semibold text-amber-800 uppercase">Pending</p>
              <p className="text-xl font-bold text-amber-900">{pendingCount}</p>
            </div>
          </div>

          <div className="p-4 bg-blue-50/60 border border-blue-200 rounded-xl flex items-center space-x-3">
            <div className="w-8 h-8 bg-blue-600 text-white rounded-lg flex items-center justify-center">
              <CheckCircle2 className="w-4 h-4" />
            </div>
            <div>
              <p className="text-[11px] font-semibold text-blue-800 uppercase">Accepted</p>
              <p className="text-xl font-bold text-blue-900">{acceptedCount}</p>
            </div>
          </div>

          <div className="p-4 bg-red-50/60 border border-red-200 rounded-xl flex items-center space-x-3">
            <div className="w-8 h-8 bg-red-500 text-white rounded-lg flex items-center justify-center">
              <XCircle className="w-4 h-4" />
            </div>
            <div>
              <p className="text-[11px] font-semibold text-red-800 uppercase">Rejected</p>
              <p className="text-xl font-bold text-red-900">{rejectedCount}</p>
            </div>
          </div>

          <div className="p-4 bg-emerald-50/60 border border-emerald-200 rounded-xl flex items-center space-x-3">
            <div className="w-8 h-8 bg-emerald-600 text-white rounded-lg flex items-center justify-center">
              <Printer className="w-4 h-4" />
            </div>
            <div>
              <p className="text-[11px] font-semibold text-emerald-800 uppercase">Generated</p>
              <p className="text-xl font-bold text-emerald-900">{generatedCount}</p>
            </div>
          </div>
        </div>
      </div>

      {/* Two column layout: Registered Schools & Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Registered Schools */}
        <div className="lg:col-span-2 bg-white rounded-2xl p-6 border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">Registered Schools</h3>
            <button
              onClick={() => onNavigateTab('schools')}
              className="text-xs font-semibold text-[#1D4ED8] hover:underline flex items-center space-x-1"
            >
              <span>View All</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
          {schools.length === 0 ? (
            <div className="py-12 text-center border-2 border-dashed border-slate-200 rounded-2xl bg-slate-50/50">
              <School className="w-8 h-8 text-slate-300 mx-auto mb-2" />
              <p className="text-sm font-semibold text-slate-700">No schools in Firestore yet</p>
              <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                Add a school here or wait for live registrations to sync from the Teacher App (com.idcard.in).
              </p>
              <button
                onClick={() => onNavigateTab('schools')}
                className="mt-4 bg-[#1D4ED8] hover:bg-blue-700 text-white text-xs font-semibold px-4 py-2 rounded-xl transition"
              >
                Add First School
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {schools.slice(0, 6).map(sch => {
                const schStudentsCount = studentCounts.get(sch.id) || 0;
                const schTeachersCount = teacherCounts.get(sch.id) || 0;
                return (
                  <div key={sch.id} className="py-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50/80 px-2 rounded-xl transition-colors">
                    <div className="flex items-center space-x-3 min-w-0">
                      {sch.logoUrl ? (
                        <img
                          src={sch.logoUrl}
                          alt={sch.schoolName}
                          loading="lazy"
                          decoding="async"
                          className="w-10 h-10 rounded-xl object-cover border border-slate-200 shadow-sm shrink-0"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#0F2957] border border-blue-200 flex items-center justify-center font-bold text-xs shrink-0">
                          {(sch.schoolName || 'S').slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 truncate">{sch.schoolName}</p>
                        <p className="text-[11px] text-slate-500 truncate">
                          {[sch.district, sch.state].filter(Boolean).join(', ') || 'Location pending'} • Code: {sch.schoolCode || sch.id}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center space-x-2">
                      <span className="text-[11px] font-semibold text-cyan-700 bg-cyan-50 px-2 py-1 rounded-lg">
                        {schTeachersCount} Teachers
                      </span>
                      <span className="text-[11px] font-semibold text-slate-700 bg-slate-100 px-2 py-1 rounded-lg">
                        {schStudentsCount} Students
                      </span>
                      <button
                        onClick={() => onSelectSchool(sch.id)}
                        className="bg-blue-50 text-[#1D4ED8] hover:bg-blue-100 font-semibold px-3 py-1.5 rounded-lg text-xs transition"
                      >
                        Workspace
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Recent Activity Audit Trail */}
        <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">Recent Activity</h3>
            <Activity className="w-4 h-4 text-slate-400" />
          </div>
          {logs.length === 0 ? (
            <div className="py-12 text-center border-2 border-dashed border-slate-200 rounded-2xl bg-slate-50/50">
              <Activity className="w-7 h-7 text-slate-300 mx-auto mb-2" />
              <p className="text-xs font-semibold text-slate-600">No activity recorded yet</p>
              <p className="text-[11px] text-slate-400 mt-0.5">Live admin & teacher events will appear here.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {logs.slice(0, 6).map(lg => {
                const meta = extractBatchMeta(lg, students, requests);
                const schoolInfo = resolveEntrySchoolInfo(lg, schoolMap, students);
                if (meta.isBulk) {
                  const sourceMeta = meta.importSource ? getImportSourceMeta(meta.importSource) : null;
                  return (
                    <div
                      key={lg.id}
                      className="p-3.5 bg-blue-50/70 rounded-xl border border-blue-200 shadow-xs space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center space-x-1 text-[10px] font-bold text-[#0F2957] bg-white px-2 py-0.5 rounded-full border border-blue-200">
                            <Building2 className="w-3 h-3 text-[#1D4ED8]" />
                            <span>{schoolInfo.schoolName}</span>
                          </span>
                          <span className="inline-flex items-center space-x-1 text-[10px] font-bold text-white bg-[#1D4ED8] px-2 py-0.5 rounded-full">
                            <Layers className="w-3 h-3" />
                            <span>BULK IMPORT</span>
                          </span>
                          {sourceMeta && (
                            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${sourceMeta.badgeClass}`}>
                              {sourceMeta.label}
                            </span>
                          )}
                        </div>
                        <span className="text-[9px] text-slate-500 shrink-0">
                          {formatTimeOnly(lg.timestamp)}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        {meta.studentCount !== undefined && (
                          <span className="font-bold text-[#0F2957] bg-white px-2 py-0.5 rounded-md border border-blue-200">
                            {meta.studentCount} {meta.studentCount === 1 ? 'Student' : 'Students'}
                          </span>
                        )}
                        {meta.classesSummary && (
                          <span className="font-medium text-blue-800">
                            Classes: {meta.classesSummary}
                          </span>
                        )}
                      </div>

                      <p className="text-[11px] text-slate-600 leading-relaxed">{lg.details}</p>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <span className="text-[9px] text-blue-700 font-medium">Actor: {lg.actor}</span>
                        {meta.importBatchId && onInspectBatchRequests && (
                          <button
                            type="button"
                            onClick={() => onInspectBatchRequests(meta.importBatchId!)}
                            className="text-[10px] font-bold text-white bg-[#0F2957] hover:bg-blue-900 px-2.5 py-1 rounded-lg transition flex items-center space-x-1"
                          >
                            <CreditCard className="w-3 h-3" />
                            <span>Inspect Pending ({meta.pendingRequestCount})</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                }

                return (
                  <div key={lg.id} className="p-3 bg-slate-50 rounded-xl border border-slate-100 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center space-x-1 text-[10px] font-bold text-[#0F2957] truncate">
                        <Building2 className="w-3 h-3 text-[#1D4ED8] shrink-0" />
                        <span className="truncate">{schoolInfo.schoolName}</span>
                      </span>
                      <span className="text-[9px] text-slate-400 shrink-0">
                        {formatTimeOnly(lg.timestamp)}
                      </span>
                    </div>
                    <p className="text-[11px] font-bold text-slate-800 truncate">{lg.action}</p>
                    <p className="text-[11px] text-slate-600 leading-relaxed">{lg.details}</p>
                    <span className="text-[9px] text-blue-600 font-medium block">Actor: {lg.actor}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
