import React, { useMemo, useState } from 'react';
import {
  ShieldCheck,
  KeyRound,
  RotateCcw,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  Mail,
  Database,
  Building2,
  X,
} from 'lucide-react';
import { sendPasswordResetEmail } from 'firebase/auth';
import { collection, doc, writeBatch } from 'firebase/firestore';
import { auth, db, firebaseConfig, writeActivityLog } from '../firebase';
import {
  ActivityLog,
  AdminProfile,
  AppNotification,
  IdCardRequest,
  School,
  SchoolAccount,
  Student,
  Teacher,
} from '../types';

interface AdminSettingsViewProps {
  currentUser: AdminProfile;
  schools: School[];
  schoolAccounts: SchoolAccount[];
  teachers: Teacher[];
  students: Student[];
  requests: IdCardRequest[];
  notifications: AppNotification[];
  logs: ActivityLog[];
  onResetPanelState: () => void;
}

const CHUNK_SIZE = 450;

async function batchDeleteDocs(targets: Array<{ collectionName: string; id: string }>) {
  for (let i = 0; i < targets.length; i += CHUNK_SIZE) {
    const slice = targets.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const target of slice) {
      batch.delete(doc(collection(db, target.collectionName), target.id));
    }
    await batch.commit();
  }
}

export const AdminSettingsView: React.FC<AdminSettingsViewProps> = ({
  currentUser,
  schools,
  schoolAccounts,
  teachers,
  students,
  requests,
  notifications,
  logs,
  onResetPanelState,
}) => {
  // Password reset email state
  const [resetEmail, setResetEmail] = useState(currentUser.email || '');
  const [sendingReset, setSendingReset] = useState(false);
  const [resetFeedback, setResetFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Panel UI reset feedback
  const [panelResetNotice, setPanelResetNotice] = useState('');

  // Reset Selected School Data modal state (2-step double confirmation)
  const [schoolModalOpen, setSchoolModalOpen] = useState(false);
  const [schoolStep, setSchoolStep] = useState<1 | 2>(1);
  const [targetSchoolId, setTargetSchoolId] = useState<string>(schools[0]?.id || '');
  const [schoolCollections, setSchoolCollections] = useState({
    students: true,
    idCards: true,
    notifications: false,
    activityLogs: false,
  });
  const [schoolConfirmText, setSchoolConfirmText] = useState('');
  const [schoolAckChecked, setSchoolAckChecked] = useState(false);
  const [deletingSchoolData, setDeletingSchoolData] = useState(false);

  // Clear All Test Records modal state (2-step double confirmation)
  const [allModalOpen, setAllModalOpen] = useState(false);
  const [allStep, setAllStep] = useState<1 | 2>(1);
  const [allCollections, setAllCollections] = useState({
    students: true,
    idCards: true,
    notifications: true,
    activityLogs: false,
    teachers: false,
    schools: false,
  });
  const [allConfirmText, setAllConfirmText] = useState('');
  const [allAckChecked, setAllAckChecked] = useState(false);
  const [deletingAllData, setDeletingAllData] = useState(false);

  // Global operation feedback
  const [opFeedback, setOpFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const selectedSchool = useMemo(
    () => schools.find((s) => s.id === targetSchoolId) || null,
    [schools, targetSchoolId]
  );

  const selectedSchoolCounts = useMemo(() => {
    if (!selectedSchool) {
      return { students: 0, idCards: 0, notifications: 0, activityLogs: 0 };
    }
    return {
      students: students.filter((s) => s.schoolId === selectedSchool.id).length,
      idCards: requests.filter((r) => r.schoolId === selectedSchool.id).length,
      notifications: notifications.filter((n) => n.schoolId === selectedSchool.id).length,
      activityLogs: logs.filter((l) => l.schoolId === selectedSchool.id).length,
    };
  }, [selectedSchool, students, requests, notifications, logs]);

  const selectedSchoolTotalToDelete = useMemo(() => {
    let total = 0;
    if (schoolCollections.students) total += selectedSchoolCounts.students;
    if (schoolCollections.idCards) total += selectedSchoolCounts.idCards;
    if (schoolCollections.notifications) total += selectedSchoolCounts.notifications;
    if (schoolCollections.activityLogs) total += selectedSchoolCounts.activityLogs;
    return total;
  }, [schoolCollections, selectedSchoolCounts]);

  const allCounts = useMemo(
    () => ({
      students: students.length,
      idCards: requests.length,
      notifications: notifications.length,
      activityLogs: logs.length,
      teachers: teachers.length,
      schools: schools.length,
    }),
    [students, requests, notifications, logs, teachers, schools]
  );

  const allTotalToDelete = useMemo(() => {
    let total = 0;
    if (allCollections.students) total += allCounts.students;
    if (allCollections.idCards) total += allCounts.idCards;
    if (allCollections.notifications) total += allCounts.notifications;
    if (allCollections.activityLogs) total += allCounts.activityLogs;
    if (allCollections.teachers) total += allCounts.teachers;
    if (allCollections.schools) total += allCounts.schools;
    return total;
  }, [allCollections, allCounts]);

  const handleSendPasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetFeedback(null);
    const trimmed = resetEmail.trim();
    if (!trimmed) {
      setResetFeedback({ type: 'error', text: 'Please enter a valid admin email address.' });
      return;
    }
    setSendingReset(true);
    try {
      await sendPasswordResetEmail(auth, trimmed);
      setResetFeedback({
        type: 'success',
        text: `Password reset email sent to ${trimmed}. Check your inbox and spam folder.`,
      });
    } catch (err: any) {
      setResetFeedback({
        type: 'error',
        text: err?.message || 'Failed to send password reset email.',
      });
    } finally {
      setSendingReset(false);
    }
  };

  const handlePanelReset = () => {
    onResetPanelState();
    setPanelResetNotice('All active filters, selected school workspace, and batch views have been reset.');
    setTimeout(() => setPanelResetNotice(''), 4000);
  };

  const openSchoolResetModal = () => {
    setOpFeedback(null);
    setTargetSchoolId(schools[0]?.id || '');
    setSchoolStep(1);
    setSchoolConfirmText('');
    setSchoolAckChecked(false);
    setSchoolCollections({
      students: true,
      idCards: true,
      notifications: false,
      activityLogs: false,
    });
    setSchoolModalOpen(true);
  };

  const handleConfirmSchoolDataReset = async () => {
    if (!selectedSchool) return;
    const expectedCode = (selectedSchool.schoolCode || selectedSchool.id).trim();
    if (schoolConfirmText.trim() !== expectedCode || !schoolAckChecked) return;

    setDeletingSchoolData(true);
    setOpFeedback(null);
    try {
      const targets: Array<{ collectionName: string; id: string }> = [];
      if (schoolCollections.students) {
        students
          .filter((s) => s.schoolId === selectedSchool.id)
          .forEach((s) => targets.push({ collectionName: 'students', id: s.id }));
      }
      if (schoolCollections.idCards) {
        requests
          .filter((r) => r.schoolId === selectedSchool.id)
          .forEach((r) => targets.push({ collectionName: 'idCards', id: r.id }));
      }
      if (schoolCollections.notifications) {
        notifications
          .filter((n) => n.schoolId === selectedSchool.id)
          .forEach((n) => targets.push({ collectionName: 'notifications', id: n.id }));
      }
      if (schoolCollections.activityLogs) {
        logs
          .filter((l) => l.schoolId === selectedSchool.id)
          .forEach((l) => targets.push({ collectionName: 'activityLogs', id: l.id }));
      }

      if (targets.length > 0) {
        await batchDeleteDocs(targets);
      }

      const clearedKeys = Object.entries(schoolCollections)
        .filter(([, checked]) => checked)
        .map(([k]) => k)
        .join(', ');

      await writeActivityLog({
        actor: currentUser.email,
        action: 'SCHOOL_DATA_RESET',
        schoolId: selectedSchool.id,
        schoolName: selectedSchool.schoolName,
        schoolCode: selectedSchool.schoolCode,
        details: `Cleared ${targets.length} records (${clearedKeys}) for school ${selectedSchool.schoolName} (${expectedCode}).`,
      });

      setOpFeedback({
        type: 'success',
        text: `Removed ${targets.length} Firestore record${targets.length === 1 ? '' : 's'} for ${selectedSchool.schoolName}.`,
      });
      setSchoolModalOpen(false);
    } catch (err: any) {
      setOpFeedback({
        type: 'error',
        text: err?.message || 'Failed to reset selected school data. Check Firestore security rules.',
      });
    } finally {
      setDeletingSchoolData(false);
    }
  };

  const openClearAllModal = () => {
    setOpFeedback(null);
    setAllStep(1);
    setAllConfirmText('');
    setAllAckChecked(false);
    setAllCollections({
      students: true,
      idCards: true,
      notifications: true,
      activityLogs: false,
      teachers: false,
      schools: false,
    });
    setAllModalOpen(true);
  };

  const handleConfirmClearAll = async () => {
    if (allConfirmText.trim() !== 'RESET ALL' || !allAckChecked) return;

    setDeletingAllData(true);
    setOpFeedback(null);
    try {
      const targets: Array<{ collectionName: string; id: string }> = [];
      if (allCollections.students) {
        students.forEach((s) => targets.push({ collectionName: 'students', id: s.id }));
      }
      if (allCollections.idCards) {
        requests.forEach((r) => targets.push({ collectionName: 'idCards', id: r.id }));
      }
      if (allCollections.notifications) {
        notifications.forEach((n) => targets.push({ collectionName: 'notifications', id: n.id }));
      }
      if (allCollections.activityLogs) {
        logs.forEach((l) => targets.push({ collectionName: 'activityLogs', id: l.id }));
      }
      if (allCollections.teachers) {
        teachers.forEach((t) => targets.push({ collectionName: 'teachers', id: t.id }));
      }
      if (allCollections.schools) {
        const schoolIdSet = new Set(schools.map((s) => s.id));
        schools.forEach((s) => targets.push({ collectionName: 'schools', id: s.id }));
        schoolAccounts.forEach((acc) => {
          if (schoolIdSet.has(acc.id) || (acc.schoolId && schoolIdSet.has(acc.schoolId))) {
            targets.push({ collectionName: 'schoolAccounts', id: acc.id });
          }
        });
      }

      if (targets.length > 0) {
        await batchDeleteDocs(targets);
      }

      const clearedKeys = Object.entries(allCollections)
        .filter(([, checked]) => checked)
        .map(([k]) => k)
        .join(', ');

      if (!allCollections.activityLogs) {
        await writeActivityLog({
          actor: currentUser.email,
          action: 'ADMIN_CLEAR_ALL_RECORDS',
          details: `Cleared ${targets.length} total Firestore documents across: ${clearedKeys}.`,
        });
      }

      setOpFeedback({
        type: 'success',
        text: `Successfully deleted ${targets.length} Firestore document${targets.length === 1 ? '' : 's'} (${clearedKeys}).`,
      });
      setAllModalOpen(false);
    } catch (err: any) {
      setOpFeedback({
        type: 'error',
        text: err?.message || 'Failed to clear selected collections. Check Firestore security rules.',
      });
    } finally {
      setDeletingAllData(false);
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      <div>
        <h2 className="text-xl font-bold text-[#0F2957]">Admin Settings & Protected Reset</h2>
        <p className="text-xs text-slate-500 mt-1">
          Manage your verified administrator account, trigger password resets, or safely clear test Firestore data.
        </p>
      </div>

      {opFeedback && (
        <div
          className={`flex items-start space-x-3 rounded-xl px-4 py-3 text-xs border ${
            opFeedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {opFeedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span className="flex-1">{opFeedback.text}</span>
          <button type="button" onClick={() => setOpFeedback(null)} className="opacity-70 hover:opacity-100">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Top Grid: Admin Profile + Password Reset */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Verified Admin Account Card */}
        <div className="bg-white rounded-2xl border border-slate-200/70 shadow-sm p-6 space-y-4">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 bg-blue-50 text-[#1D4ED8] rounded-xl">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">Verified Admin Account</h3>
              <p className="text-[11px] text-slate-500">Authenticated via Firebase Auth & /admins/{'{uid}'}</p>
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-100 rounded-xl p-4 space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500 font-medium">Admin Email</span>
              <span className="font-semibold text-slate-900 break-all">{currentUser.email}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500 font-medium">Firebase UID</span>
              <span className="font-mono text-[11px] text-slate-700 break-all">{currentUser.uid}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500 font-medium">Role</span>
              <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold text-[11px]">
                {currentUser.role || 'Admin'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500 font-medium">Connected Project</span>
              <span className="font-mono text-[11px] text-[#1D4ED8] font-semibold">
                {firebaseConfig.projectId}
              </span>
            </div>
          </div>
        </div>

        {/* Password Reset Email Card */}
        <div className="bg-white rounded-2xl border border-slate-200/70 shadow-sm p-6 space-y-4">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 bg-amber-50 text-amber-600 rounded-xl">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">Send Password Reset Email</h3>
              <p className="text-[11px] text-slate-500">
                Dispatches a secure Firebase reset link to your email address.
              </p>
            </div>
          </div>

          <form onSubmit={handleSendPasswordReset} className="space-y-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Admin Email Address</label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={resetEmail}
                  onChange={(e) => setResetEmail(e.target.value)}
                  className="w-full pl-9 pr-3 py-2.5 text-xs border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="admin@yourdomain.com"
                />
              </div>
            </div>

            {resetFeedback && (
              <div
                className={`rounded-xl px-3 py-2 text-[11px] border ${
                  resetFeedback.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-red-50 border-red-200 text-red-700'
                }`}
              >
                {resetFeedback.text}
              </div>
            )}

            <button
              type="submit"
              disabled={sendingReset}
              className="w-full sm:w-auto px-4 py-2.5 bg-[#0F2957] hover:bg-blue-900 text-white text-xs font-semibold rounded-xl transition disabled:opacity-50"
            >
              {sendingReset ? 'Sending Reset Link...' : 'Send Password Reset Email'}
            </button>
          </form>
        </div>
      </div>

      {/* Live Firestore Counts Snapshot */}
      <div className="bg-white rounded-2xl border border-slate-200/70 shadow-sm p-6 space-y-4">
        <div className="flex items-center space-x-3">
          <div className="p-2.5 bg-slate-100 text-slate-700 rounded-xl">
            <Database className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">Live Firestore Collection Counts</h3>
            <p className="text-[11px] text-slate-500">
              Real-time document counts synced directly from project {firebaseConfig.projectId}.
            </p>
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-center">
          {[
            { label: 'schools', count: allCounts.schools },
            { label: 'teachers', count: allCounts.teachers },
            { label: 'students', count: allCounts.students },
            { label: 'idCards', count: allCounts.idCards },
            { label: 'notifications', count: allCounts.notifications },
            { label: 'activityLogs', count: allCounts.activityLogs },
          ].map((item) => (
            <div key={item.label} className="bg-slate-50 border border-slate-100 rounded-xl p-3">
              <div className="text-xl font-bold text-[#0F2957]">{item.count}</div>
              <div className="text-[10px] font-mono font-semibold text-slate-500 mt-0.5">{item.label}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Reset Panel Filters & UI State */}
      <div className="bg-white rounded-2xl border border-slate-200/70 shadow-sm p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center space-x-2">
            <RotateCcw className="w-4 h-4 text-[#1D4ED8]" />
            <h3 className="text-sm font-bold text-slate-900">Reset Panel Filters & Workspace State</h3>
          </div>
          <p className="text-xs text-slate-500">
            Clears active batch inspection filters, returns to the main dashboard, and resets local UI state without modifying Firestore.
          </p>
          {panelResetNotice && (
            <p className="text-[11px] text-emerald-700 font-semibold pt-1">{panelResetNotice}</p>
          )}
        </div>
        <button
          type="button"
          onClick={handlePanelReset}
          className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-xl transition shrink-0"
        >
          Reset Panel View
        </button>
      </div>

      {/* Protected Danger Zone */}
      <div className="bg-white rounded-2xl border border-red-200 shadow-sm overflow-hidden">
        <div className="bg-red-50 px-6 py-4 border-b border-red-100 flex items-center space-x-3">
          <AlertTriangle className="w-5 h-5 text-red-600 shrink-0" />
          <div>
            <h3 className="text-sm font-bold text-red-900">Protected Data Reset Actions (Danger Zone)</h3>
            <p className="text-[11px] text-red-700">
              All deletions require double confirmation and immediately update the live Android Teacher App.
            </p>
          </div>
        </div>

        <div className="divide-y divide-slate-100">
          {/* Selected School Reset */}
          <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center space-x-2">
                <Building2 className="w-4 h-4 text-red-600" />
                <h4 className="text-sm font-bold text-slate-900">Reset Selected School Data</h4>
              </div>
              <p className="text-xs text-slate-500">
                Permanently remove students, ID card requests, notifications, or audit logs for one specific school.
              </p>
            </div>
            <button
              type="button"
              disabled={schools.length === 0}
              onClick={openSchoolResetModal}
              className="px-4 py-2.5 bg-white border border-red-300 text-red-700 hover:bg-red-50 text-xs font-semibold rounded-xl transition shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Reset School Data
            </button>
          </div>

          {/* Clear All Test Records */}
          <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center space-x-2">
                <Trash2 className="w-4 h-4 text-red-600" />
                <h4 className="text-sm font-bold text-slate-900">Clear All Test Records</h4>
              </div>
              <p className="text-xs text-slate-500">
                Batch-delete selected collections across the entire Firestore database (chunked safely in batches of {CHUNK_SIZE}).
              </p>
            </div>
            <button
              type="button"
              onClick={openClearAllModal}
              className="px-4 py-2.5 bg-red-600 hover:bg-red-700 text-white text-xs font-semibold rounded-xl transition shrink-0"
            >
              Clear All Records
            </button>
          </div>
        </div>
      </div>

      {/* Double-Confirmation Modal: Reset Selected School Data */}
      {schoolModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F2957]/60 p-3 sm:p-6">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full max-h-[90vh] flex flex-col overflow-hidden border border-slate-200 animate-in">
            <div className="shrink-0 bg-red-600 px-6 py-4 text-white flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold">
                  Reset School Data — Step {schoolStep} of 2
                </h3>
                <p className="text-[11px] text-red-100">
                  {schoolStep === 1
                    ? 'Choose school and collections to permanently delete.'
                    : 'Final verification before permanent deletion.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSchoolModalOpen(false)}
                className="text-white/80 hover:text-white p-1 rounded-lg hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {schoolStep === 1 ? (
              <div className="flex-1 min-h-0 overflow-y-auto smooth-scroll p-6 space-y-5 text-xs">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1.5">Select School</label>
                  <select
                    value={targetSchoolId}
                    onChange={(e) => setTargetSchoolId(e.target.value)}
                    className="w-full px-3 py-2.5 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-red-500"
                  >
                    {schools.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.schoolName} ({s.schoolCode || s.id})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-2">
                  <label className="block text-[11px] font-semibold text-slate-700">Collections to Clear</label>
                  {(
                    [
                      { key: 'students', label: 'Students', count: selectedSchoolCounts.students },
                      { key: 'idCards', label: 'ID Card Requests', count: selectedSchoolCounts.idCards },
                      { key: 'notifications', label: 'Notifications', count: selectedSchoolCounts.notifications },
                      { key: 'activityLogs', label: 'Activity Logs', count: selectedSchoolCounts.activityLogs },
                    ] as const
                  ).map((item) => (
                    <label
                      key={item.key}
                      className="flex items-center justify-between p-3 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer"
                    >
                      <div className="flex items-center space-x-2.5">
                        <input
                          type="checkbox"
                          checked={schoolCollections[item.key]}
                          onChange={(e) =>
                            setSchoolCollections({ ...schoolCollections, [item.key]: e.target.checked })
                          }
                          className="rounded text-red-600 focus:ring-red-500"
                        />
                        <span className="font-semibold text-slate-800">{item.label}</span>
                      </div>
                      <span className="text-[11px] font-mono font-bold text-slate-600">
                        {item.count} docs
                      </span>
                    </label>
                  ))}
                </div>

                <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setSchoolModalOpen(false)}
                    className="px-4 py-2 bg-slate-100 text-slate-700 rounded-xl font-medium hover:bg-slate-200 transition"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={
                      !selectedSchool ||
                      (!schoolCollections.students &&
                        !schoolCollections.idCards &&
                        !schoolCollections.notifications &&
                        !schoolCollections.activityLogs)
                    }
                    onClick={() => {
                      setSchoolConfirmText('');
                      setSchoolAckChecked(false);
                      setSchoolStep(2);
                    }}
                    className="px-4 py-2 bg-red-600 text-white rounded-xl font-semibold hover:bg-red-700 transition disabled:opacity-40"
                  >
                    Continue ({selectedSchoolTotalToDelete} docs)
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex-1 min-h-0 overflow-y-auto smooth-scroll p-6 space-y-5 text-xs">
                <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-red-800 space-y-1">
                  <p className="font-bold">Irreversible Action</p>
                  <p>
                    You are about to delete <strong>{selectedSchoolTotalToDelete}</strong> document
                    {selectedSchoolTotalToDelete === 1 ? '' : 's'} for{' '}
                    <strong>{selectedSchool?.schoolName}</strong>.
                  </p>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1.5">
                    Type the exact school code{' '}
                    <span className="font-mono bg-slate-100 px-1.5 py-0.5 rounded text-red-700 font-bold">
                      {(selectedSchool?.schoolCode || selectedSchool?.id || '').trim()}
                    </span>{' '}
                    to confirm:
                  </label>
                  <input
                    type="text"
                    value={schoolConfirmText}
                    onChange={(e) => setSchoolConfirmText(e.target.value)}
                    placeholder={(selectedSchool?.schoolCode || selectedSchool?.id || '').trim()}
                    className="w-full px-3 py-2.5 border border-slate-300 rounded-xl font-mono focus:outline-none focus:ring-2 focus:ring-red-500"
                  />
                </div>

                <label className="flex items-start space-x-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={schoolAckChecked}
                    onChange={(e) => setSchoolAckChecked(e.target.checked)}
                    className="mt-0.5 rounded text-red-600 focus:ring-red-500"
                  />
                  <span className="text-slate-700 leading-relaxed">
                    I understand this permanently removes the selected records from live Firestore and cannot be undone.
                  </span>
                </label>

                <div className="flex justify-between pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    disabled={deletingSchoolData}
                    onClick={() => setSchoolStep(1)}
                    className="px-4 py-2 bg-slate-100 text-slate-700 rounded-xl font-medium hover:bg-slate-200 transition"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    disabled={
                      deletingSchoolData ||
                      !schoolAckChecked ||
                      schoolConfirmText.trim() !== (selectedSchool?.schoolCode || selectedSchool?.id || '').trim()
                    }
                    onClick={handleConfirmSchoolDataReset}
                    className="px-4 py-2 bg-red-600 text-white rounded-xl font-semibold hover:bg-red-700 transition disabled:opacity-40"
                  >
                    {deletingSchoolData ? 'Deleting...' : 'Permanently Delete Data'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Double-Confirmation Modal: Clear All Test Records */}
      {allModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F2957]/60 p-3 sm:p-6">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full max-h-[90vh] flex flex-col overflow-hidden border border-slate-200 animate-in">
            <div className="shrink-0 bg-red-700 px-6 py-4 text-white flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold">
                  Clear All Test Records — Step {allStep} of 2
                </h3>
                <p className="text-[11px] text-red-100">
                  {allStep === 1
                    ? 'Select Firestore collections to purge globally.'
                    : 'Type RESET ALL to authorize batch deletion.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAllModalOpen(false)}
                className="text-white/80 hover:text-white p-1 rounded-lg hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {allStep === 1 ? (
              <div className="flex-1 min-h-0 overflow-y-auto smooth-scroll p-6 space-y-4 text-xs">
                <div className="space-y-2 max-h-[50vh] overflow-y-auto">
                  {(
                    [
                      { key: 'students', label: 'students', count: allCounts.students },
                      { key: 'idCards', label: 'idCards', count: allCounts.idCards },
                      { key: 'notifications', label: 'notifications', count: allCounts.notifications },
                      { key: 'activityLogs', label: 'activityLogs', count: allCounts.activityLogs },
                      { key: 'teachers', label: 'teachers', count: allCounts.teachers },
                      { key: 'schools', label: 'schools (high risk)', count: allCounts.schools },
                    ] as const
                  ).map((item) => (
                    <label
                      key={item.key}
                      className="flex items-center justify-between p-3 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer"
                    >
                      <div className="flex items-center space-x-2.5">
                        <input
                          type="checkbox"
                          checked={allCollections[item.key]}
                          onChange={(e) =>
                            setAllCollections({ ...allCollections, [item.key]: e.target.checked })
                          }
                          className="rounded text-red-600 focus:ring-red-500"
                        />
                        <span className="font-mono font-semibold text-slate-800">{item.label}</span>
                      </div>
                      <span className="text-[11px] font-mono font-bold text-slate-600">
                        {item.count} docs
                      </span>
                    </label>
                  ))}
                </div>

                <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setAllModalOpen(false)}
                    className="px-4 py-2 bg-slate-100 text-slate-700 rounded-xl font-medium hover:bg-slate-200 transition"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={!Object.values(allCollections).some(Boolean)}
                    onClick={() => {
                      setAllConfirmText('');
                      setAllAckChecked(false);
                      setAllStep(2);
                    }}
                    className="px-4 py-2 bg-red-600 text-white rounded-xl font-semibold hover:bg-red-700 transition disabled:opacity-40"
                  >
                    Continue ({allTotalToDelete} docs)
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex-1 min-h-0 overflow-y-auto smooth-scroll p-6 space-y-5 text-xs">
                <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-red-800 space-y-1">
                  <p className="font-bold">Critical Database Wipe Warning</p>
                  <p>
                    You are about to permanently delete <strong>{allTotalToDelete}</strong> document
                    {allTotalToDelete === 1 ? '' : 's'} across project{' '}
                    <span className="font-mono font-bold">{firebaseConfig.projectId}</span>.
                  </p>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1.5">
                    Type <span className="font-mono bg-slate-100 px-1.5 py-0.5 rounded text-red-700 font-bold">RESET ALL</span> to confirm:
                  </label>
                  <input
                    type="text"
                    value={allConfirmText}
                    onChange={(e) => setAllConfirmText(e.target.value)}
                    placeholder="RESET ALL"
                    className="w-full px-3 py-2.5 border border-slate-300 rounded-xl font-mono focus:outline-none focus:ring-2 focus:ring-red-500"
                  />
                </div>

                <label className="flex items-start space-x-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allAckChecked}
                    onChange={(e) => setAllAckChecked(e.target.checked)}
                    className="mt-0.5 rounded text-red-600 focus:ring-red-500"
                  />
                  <span className="text-slate-700 leading-relaxed">
                    I understand this action cannot be undone and affects the live Teacher App immediately.
                  </span>
                </label>

                <div className="flex justify-between pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    disabled={deletingAllData}
                    onClick={() => setAllStep(1)}
                    className="px-4 py-2 bg-slate-100 text-slate-700 rounded-xl font-medium hover:bg-slate-200 transition"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    disabled={deletingAllData || !allAckChecked || allConfirmText.trim() !== 'RESET ALL'}
                    onClick={handleConfirmClearAll}
                    className="px-4 py-2 bg-red-700 text-white rounded-xl font-semibold hover:bg-red-800 transition disabled:opacity-40"
                  >
                    {deletingAllData ? 'Purging...' : 'Confirm & Delete All'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
