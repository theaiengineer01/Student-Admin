import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  auth,
  db,
  firebaseConfig,
  handleFirestoreError,
  OperationType,
  verifyAdminRecord,
} from './firebase';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { collection, doc, onSnapshot, writeBatch } from 'firebase/firestore';
import { AlertTriangle, Building2, School as SchoolIcon, Users, X } from 'lucide-react';
import {
  ActivityLog,
  AdminProfile,
  AppNotification,
  IdCardRequest,
  School,
  SchoolAccount,
  Student,
  Teacher,
} from './types';
import { LoginModal } from './components/LoginModal';
import { Navbar } from './components/Navbar';
import { Sidebar } from './components/Sidebar';
import { DashboardOverview } from './components/DashboardOverview';
import { SchoolsManagement } from './components/SchoolsManagement';
import { SchoolWorkspace } from './components/SchoolWorkspace';
import { IdCardRequestsView } from './components/IdCardRequestsView';
import { IdCardDesigner } from './components/IdCardDesigner';
import { NotificationsLogsView } from './components/NotificationsLogsView';
import { AdminSettingsView } from './components/AdminSettingsView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { toDateMillis } from './utils/dateUtils';
import { normalizeStudentRecord } from './utils/importUtils';

export default function App() {
  const [adminProfile, setAdminProfile] = useState<AdminProfile | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [authError, setAuthError] = useState('');
  const [currentTab, setCurrentTab] = useState('dashboard');
  const [selectedSchoolWorkspaceId, setSelectedSchoolWorkspaceId] = useState<string | null>(null);
  const [inspectBatchId, setInspectBatchId] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Live Firestore states (zero mock/placeholder data)
  const [schools, setSchools] = useState<School[]>([]);
  const [schoolAccounts, setSchoolAccounts] = useState<SchoolAccount[]>([]);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [requests, setRequests] = useState<IdCardRequest[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [syncError, setSyncError] = useState('');
  const [initialLoading, setInitialLoading] = useState(false);

  // Verify every authenticated session against Firestore /admins/{uid}
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (!user) {
        setAdminProfile(null);
        setAuthChecked(true);
        return;
      }

      try {
        const verified = await verifyAdminRecord(user);
        setAdminProfile(verified);
        setAuthError('');
      } catch (err: any) {
        try {
          await signOut(auth);
        } catch {
          // ignore sign-out error
        }
        setAdminProfile(null);
        const uid = user.uid;
        setAuthError(
          `Unable to verify admin access for /admins/${uid} in project "${firebaseConfig.projectId}": ${
            err?.message || 'Access denied.'
          }`
        );
      } finally {
        setAuthChecked(true);
      }
    });

    return () => unsubscribe();
  }, []);

  // Attach real-time Firestore onSnapshot listeners for all live collections
  useEffect(() => {
    if (!adminProfile) {
      setSchools([]);
      setSchoolAccounts([]);
      setTeachers([]);
      setStudents([]);
      setRequests([]);
      setNotifications([]);
      setLogs([]);
      setSyncError('');
      setInitialLoading(false);
      return;
    }

    setInitialLoading(true);
    let schoolsLoaded = false;

    const handleListenerError = (collectionName: string) => (err: any) => {
      setInitialLoading(false);
      try {
        handleFirestoreError(err, OperationType.LIST, collectionName);
      } catch (structuredErr: any) {
        setSyncError(
          `Real-time sync error on "${collectionName}" (UID: ${adminProfile.uid} | Project: ${firebaseConfig.projectId}): ${
            err?.message || structuredErr?.message || 'Permission denied or network unavailable.'
          }`
        );
      }
    };

    const unsubSchools = onSnapshot(
      collection(db, 'schools'),
      (snapshot) => {
        setSchools(snapshot.docs.map((d) => ({ id: d.id, ...d.data() }) as School));
        if (!schoolsLoaded) {
          schoolsLoaded = true;
          setInitialLoading(false);
        }
      },
      handleListenerError('schools')
    );

    const unsubAccounts = onSnapshot(
      collection(db, 'schoolAccounts'),
      (snapshot) => {
        setSchoolAccounts(
          snapshot.docs.map((d) => ({ id: d.id, ...d.data() }) as SchoolAccount)
        );
      },
      handleListenerError('schoolAccounts')
    );

    const unsubTeachers = onSnapshot(
      collection(db, 'teachers'),
      (snapshot) => {
        setTeachers(snapshot.docs.map((d) => ({ id: d.id, ...d.data() }) as Teacher));
      },
      handleListenerError('teachers')
    );

    const unsubStudents = onSnapshot(
      collection(db, 'students'),
      (snapshot) => {
        setStudents(snapshot.docs.map((d) => normalizeStudentRecord(d.id, d.data())));
      },
      handleListenerError('students')
    );

    const unsubRequests = onSnapshot(
      collection(db, 'idCards'),
      (snapshot) => {
        setRequests(snapshot.docs.map((d) => ({ id: d.id, ...d.data() }) as IdCardRequest));
      },
      handleListenerError('idCards')
    );

    const unsubNotifs = onSnapshot(
      collection(db, 'notifications'),
      (snapshot) => {
        const list: AppNotification[] = snapshot.docs
          .map((d) => ({ id: d.id, ...d.data() }) as AppNotification)
          .sort((a, b) => toDateMillis(b.createdAt) - toDateMillis(a.createdAt));
        setNotifications(list);
      },
      handleListenerError('notifications')
    );

    const unsubLogs = onSnapshot(
      collection(db, 'activityLogs'),
      (snapshot) => {
        const list: ActivityLog[] = snapshot.docs
          .map((d) => ({ id: d.id, ...d.data() }) as ActivityLog)
          .sort(
            (a, b) =>
              toDateMillis(b.timestamp || (b as any).createdAt) -
              toDateMillis(a.timestamp || (a as any).createdAt)
          );
        setLogs(list);
      },
      handleListenerError('activityLogs')
    );

    return () => {
      unsubSchools();
      unsubAccounts();
      unsubTeachers();
      unsubStudents();
      unsubRequests();
      unsubNotifs();
      unsubLogs();
    };
  }, [adminProfile]);

  const handleLogout = useCallback(async () => {
    try {
      await signOut(auth);
    } catch {
      // ignore
    }
    setAdminProfile(null);
    setSelectedSchoolWorkspaceId(null);
    setInspectBatchId(null);
    setAuthError('');
  }, []);

  const handleMarkNotificationsRead = useCallback(async () => {
    const unread = notifications.filter((n) => !n.read);
    if (unread.length === 0) return;

    try {
      const CHUNK = 450;
      for (let i = 0; i < unread.length; i += CHUNK) {
        const batch = writeBatch(db);
        for (const notif of unread.slice(i, i + CHUNK)) {
          batch.update(doc(db, 'notifications', notif.id), { read: true });
        }
        await batch.commit();
      }
    } catch (err: any) {
      setSyncError(`Failed to mark notifications read: ${err?.message || 'Permission denied.'}`);
    }
  }, [notifications]);

  const handleInspectBatchRequests = useCallback((batchId: string) => {
    setSelectedSchoolWorkspaceId(null);
    setInspectBatchId(batchId);
    setCurrentTab('requests');
  }, []);

  const handleResetPanelState = useCallback(() => {
    setSelectedSchoolWorkspaceId(null);
    setInspectBatchId(null);
    setSyncError('');
    setCurrentTab('dashboard');
  }, []);

  const pendingRequestsCount = useMemo(
    () => requests.filter((r) => r.status === 'Pending').length,
    [requests]
  );

  const activeSchoolForWorkspace = useMemo(
    () => schools.find((s) => s.id === selectedSchoolWorkspaceId),
    [schools, selectedSchoolWorkspaceId]
  );

  const schoolCountsMap = useMemo(() => {
    const stuMap = new Map<string, number>();
    for (const s of students) {
      if (!s.archived) stuMap.set(s.schoolId, (stuMap.get(s.schoolId) || 0) + 1);
    }
    const teaMap = new Map<string, number>();
    for (const t of teachers) {
      teaMap.set(t.schoolId, (teaMap.get(t.schoolId) || 0) + 1);
    }
    return { stuMap, teaMap };
  }, [students, teachers]);

  if (!authChecked) {
    return (
      <div className="h-screen bg-[#0F2957] flex items-center justify-center text-white">
        <div className="animate-spin rounded-full h-11 w-11 border-b-2 border-white"></div>
      </div>
    );
  }

  if (!adminProfile) {
    return (
      <LoginModal
        externalError={authError}
        onLoginSuccess={(admin) => {
          setAuthError('');
          setAdminProfile(admin);
        }}
      />
    );
  }

  return (
    <ErrorBoundary>
    <div className="h-screen overflow-hidden bg-slate-100 flex flex-col font-sans">
      <Navbar
        currentUser={adminProfile}
        schools={schools}
        notifications={notifications}
        students={students}
        requests={requests}
        selectedSchoolId={selectedSchoolWorkspaceId}
        onSelectSchool={(id) => {
          setSelectedSchoolWorkspaceId(id);
          if (id) setCurrentTab('workspace');
          else setCurrentTab('dashboard');
        }}
        onLogout={handleLogout}
        onMarkNotificationsRead={handleMarkNotificationsRead}
        onInspectBatchRequests={handleInspectBatchRequests}
        onOpenMobileMenu={() => setMobileMenuOpen(true)}
      />

      {initialLoading && (
        <div className="h-0.5 w-full bg-blue-100 overflow-hidden shrink-0">
          <div className="h-full w-1/3 bg-[#1D4ED8] animate-pulse rounded-full" />
        </div>
      )}

      <div className="flex-1 flex min-h-0 overflow-hidden">
        <Sidebar
          currentTab={selectedSchoolWorkspaceId ? 'students' : currentTab}
          onSelectTab={(tab) => {
            setSelectedSchoolWorkspaceId(null);
            if (tab !== 'requests') setInspectBatchId(null);
            setCurrentTab(tab);
          }}
          pendingRequestsCount={pendingRequestsCount}
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
        />

        <main className="flex-1 overflow-y-auto smooth-scroll p-4 sm:p-6 md:p-8">
          <div className="max-w-7xl w-full mx-auto space-y-4">
          {syncError && (
            <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3 text-xs flex items-start space-x-2.5 break-words">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="flex-1 min-w-0 break-all">{syncError}</span>
              <button
                type="button"
                onClick={() => setSyncError('')}
                className="text-red-500 hover:text-red-800 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {selectedSchoolWorkspaceId && activeSchoolForWorkspace ? (
            <SchoolWorkspace
              school={activeSchoolForWorkspace}
              students={students}
              requests={requests}
              actorEmail={adminProfile.email}
              onBack={() => {
                setSelectedSchoolWorkspaceId(null);
                setCurrentTab('schools');
              }}
              onRefresh={() => {}}
              onInspectBatchRequests={handleInspectBatchRequests}
            />
          ) : (
            <>
              {currentTab === 'dashboard' && (
                <DashboardOverview
                  schools={schools}
                  teachers={teachers}
                  students={students}
                  requests={requests}
                  logs={logs}
                  onNavigateTab={(tab) => setCurrentTab(tab)}
                  onSelectSchool={(id) => {
                    setSelectedSchoolWorkspaceId(id);
                    setCurrentTab('workspace');
                  }}
                  onInspectBatchRequests={handleInspectBatchRequests}
                />
              )}

              {currentTab === 'schools' && (
                <SchoolsManagement
                  schools={schools}
                  schoolAccounts={schoolAccounts}
                  teachers={teachers}
                  students={students}
                  actorEmail={adminProfile.email}
                  onSelectSchoolWorkspace={(id) => {
                    setSelectedSchoolWorkspaceId(id);
                    setCurrentTab('workspace');
                  }}
                />
              )}

              {currentTab === 'students' && (
                <div className="space-y-6 animate-in">
                  <div>
                    <h2 className="text-xl font-bold text-[#0F2957]">Select a School Workspace</h2>
                    <p className="text-xs text-slate-500 mt-1">
                      Each school is strictly isolated by school ID. Choose a school to manage students, bulk import batches, Excel/CSV exports, and HD photo ZIP downloads.
                    </p>
                  </div>

                  {schools.length === 0 ? (
                    <div className="bg-white rounded-2xl border border-slate-200/70 p-12 text-center space-y-3 shadow-sm">
                      <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                        <Building2 className="w-6 h-6" />
                      </div>
                      <h3 className="text-sm font-bold text-slate-800">No Schools Registered Yet</h3>
                      <p className="text-xs text-slate-500 max-w-md mx-auto">
                        Add a school from School Management or wait for live registrations from Firestore to open a student workspace.
                      </p>
                      <button
                        type="button"
                        onClick={() => setCurrentTab('schools')}
                        className="mt-2 px-4 py-2 bg-[#1D4ED8] text-white text-xs font-semibold rounded-xl hover:bg-blue-800 transition-colors"
                      >
                        Go to School Management
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                      {schools.map((school) => {
                        const stuCount = schoolCountsMap.stuMap.get(school.id) || 0;
                        const teacherCount = schoolCountsMap.teaMap.get(school.id) || 0;
                        return (
                          <button
                            key={school.id}
                            type="button"
                            onClick={() => {
                              setSelectedSchoolWorkspaceId(school.id);
                              setCurrentTab('workspace');
                            }}
                            className="text-left bg-white rounded-2xl border border-slate-200/70 p-5 shadow-sm hover:shadow-md hover:border-blue-300 transition-all space-y-4"
                          >
                            <div className="flex items-center space-x-3">
                              {school.logoUrl ? (
                                <img
                                  src={school.logoUrl}
                                  alt={school.schoolName}
                                  loading="lazy"
                                  decoding="async"
                                  className="w-11 h-11 rounded-xl object-cover border border-slate-200 shrink-0"
                                />
                              ) : (
                                <div className="w-11 h-11 rounded-xl bg-blue-50 text-[#1D4ED8] flex items-center justify-center shrink-0">
                                  <SchoolIcon className="w-5 h-5" />
                                </div>
                              )}
                              <div className="min-w-0">
                                <h3 className="text-sm font-bold text-slate-900 truncate">
                                  {school.schoolName}
                                </h3>
                                <p className="text-[11px] font-mono text-slate-500">
                                  {school.schoolCode || school.id}
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-100">
                              <span className="flex items-center space-x-1 text-slate-600 font-medium">
                                <Users className="w-3.5 h-3.5 text-blue-600" />
                                <span>{stuCount} Students</span>
                              </span>
                              <span className="text-slate-500 font-medium">
                                {teacherCount} Teachers
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {currentTab === 'requests' && (
                <IdCardRequestsView
                  requests={requests}
                  schools={schools}
                  students={students}
                  actorEmail={adminProfile.email}
                  onRefresh={() => {}}
                  initialBatchId={inspectBatchId}
                  initialTab={inspectBatchId ? 'Pending' : undefined}
                  onClearInitialBatch={() => setInspectBatchId(null)}
                />
              )}

              {currentTab === 'designer' && (
                <IdCardDesigner
                  schools={schools}
                  students={students}
                  actorEmail={adminProfile.email}
                />
              )}

              {currentTab === 'logs' && (
                <NotificationsLogsView
                  notifications={notifications}
                  logs={logs}
                  schools={schools}
                  students={students}
                  requests={requests}
                  onInspectBatchRequests={handleInspectBatchRequests}
                />
              )}

              {currentTab === 'settings' && (
                <AdminSettingsView
                  currentUser={adminProfile}
                  schools={schools}
                  schoolAccounts={schoolAccounts}
                  teachers={teachers}
                  students={students}
                  requests={requests}
                  notifications={notifications}
                  logs={logs}
                  onResetPanelState={handleResetPanelState}
                />
              )}
            </>
          )}
          </div>
        </main>
      </div>
    </div>
    </ErrorBoundary>
  );
}
