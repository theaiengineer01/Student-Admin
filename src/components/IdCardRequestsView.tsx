import React, { useEffect, useMemo, useState } from 'react';
import { IdCardRequest, School, Student } from '../types';
import {
  CheckCircle2,
  XCircle,
  Printer,
  X,
  Layers,
  Filter,
  User,
  Clock,
  Download,
} from 'lucide-react';
import { doc, updateDoc, setDoc, writeBatch } from 'firebase/firestore';
import { db, writeActivityLog } from '../firebase';
import {
  formatClassesSummary,
  getImportSourceMeta,
  getStudentPhotoSrc,
  IMPORT_SOURCE_FILTERS,
  normalizeImportSource,
} from '../utils/importUtils';
import { downloadSingleStudentPhoto } from '../utils/exportUtils';
import { formatDateOnly } from '../utils/dateUtils';

type StatusTab = 'All' | 'Pending' | 'Accepted' | 'Rejected' | 'Generated';

interface IdCardRequestsViewProps {
  requests: IdCardRequest[];
  schools: School[];
  students: Student[];
  actorEmail: string;
  onRefresh: () => void;
  initialBatchId?: string | null;
  initialTab?: StatusTab;
  onClearInitialBatch?: () => void;
}

export const IdCardRequestsView: React.FC<IdCardRequestsViewProps> = ({
  requests,
  schools,
  students,
  actorEmail,
  onRefresh,
  initialBatchId,
  initialTab,
  onClearInitialBatch
}) => {
  const [activeTab, setActiveTab] = useState<StatusTab>(initialTab || 'Pending');
  const [selectedImportSource, setSelectedImportSource] = useState<string>('ALL');
  const [selectedBatchId, setSelectedBatchId] = useState<string>(initialBatchId || 'ALL');
  const [selectedRequestIds, setSelectedRequestIds] = useState<string[]>([]);
  const [bulkRemark, setBulkRemark] = useState('');
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [reviewingRequest, setReviewingRequest] = useState<IdCardRequest | null>(null);
  const [adminRemark, setAdminRemark] = useState('');
  const [previewStudent, setPreviewStudent] = useState<Student | null>(null);
  const [brokenPhotoIds, setBrokenPhotoIds] = useState<Record<string, boolean>>({});
  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');

  useEffect(() => {
    if (initialBatchId) {
      setSelectedBatchId(initialBatchId);
      setActiveTab(initialTab || 'Pending');
      setSelectedImportSource('ALL');
    }
  }, [initialBatchId, initialTab]);

  // O(1) lookup maps instead of repeated O(N) array scans
  const studentMap = useMemo(() => {
    const map = new Map<string, Student>();
    for (const stu of students) map.set(stu.id, stu);
    return map;
  }, [students]);

  const schoolMap = useMemo(() => {
    const map = new Map<string, School>();
    for (const sch of schools) map.set(sch.id, sch);
    return map;
  }, [schools]);

  const getEffectiveFields = (req: IdCardRequest) => {
    const stu = studentMap.get(req.studentId);
    return {
      student: stu,
      importSource: req.importSource || stu?.importSource,
      importBatchId: req.importBatchId || stu?.importBatchId,
      photoFileName: req.photoFileName || stu?.photoFileName,
    };
  };

  const batchIds = useMemo(() => {
    const set = new Set<string>();
    for (const req of requests) {
      const stu = studentMap.get(req.studentId);
      const id = req.importBatchId || stu?.importBatchId;
      if (id && id.trim()) set.add(id.trim());
    }
    return Array.from(set).sort();
  }, [requests, studentMap]);

  // Requests filtered by source & batch (used for tab counts so counts stay accurate)
  const scopedRequests = useMemo(() => {
    return requests.filter(req => {
      const stu = studentMap.get(req.studentId);
      const effSource = req.importSource || stu?.importSource;
      const effBatchId = req.importBatchId || stu?.importBatchId;
      const matchesSource =
        selectedImportSource === 'ALL' ||
        normalizeImportSource(effSource) === selectedImportSource;
      const matchesBatch =
        selectedBatchId === 'ALL' ||
        (selectedBatchId === '__LEGACY__' ? !effBatchId : effBatchId === selectedBatchId);
      return matchesSource && matchesBatch;
    });
  }, [requests, studentMap, selectedImportSource, selectedBatchId]);

  const filteredRequests = useMemo(() => {
    if (activeTab === 'All') return scopedRequests;
    return scopedRequests.filter(req => req.status === activeTab);
  }, [scopedRequests, activeTab]);

  const selectedIdSet = useMemo(() => new Set(selectedRequestIds), [selectedRequestIds]);

  const clearBatchFilter = () => {
    setSelectedBatchId('ALL');
    if (onClearInitialBatch) onClearInitialBatch();
  };

  const handleSelectAll = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.checked) {
      setSelectedRequestIds(filteredRequests.map(r => r.id));
    } else {
      setSelectedRequestIds([]);
    }
  };

  const handleSelectOne = (id: string) => {
    if (selectedIdSet.has(id)) {
      setSelectedRequestIds(selectedRequestIds.filter(i => i !== id));
    } else {
      setSelectedRequestIds([...selectedRequestIds, id]);
    }
  };

  const getDefaultRemark = (newStatus: 'Pending' | 'Accepted' | 'Rejected' | 'Generated') => {
    if (newStatus === 'Accepted') return 'Approved by Admin';
    if (newStatus === 'Rejected') return 'Rejected by Admin';
    if (newStatus === 'Pending') return 'Marked Pending for review by Admin';
    return 'ID Card printed & generated';
  };

  const handleUpdateStatus = async (
    req: IdCardRequest,
    newStatus: 'Pending' | 'Accepted' | 'Rejected' | 'Generated'
  ) => {
    setUpdatingStatus(true);
    try {
      const now = new Date().toISOString();
      const remark = adminRemark.trim() || getDefaultRemark(newStatus);
      const eff = getEffectiveFields(req);
      const sch = schoolMap.get(req.schoolId);

      // Update request status
      await updateDoc(doc(db, 'idCards', req.id), {
        status: newStatus,
        adminRemark: remark,
        updatedAt: now,
      });

      // Also update student document idCardStatus
      if (req.studentId) {
        await updateDoc(doc(db, 'students', req.studentId), {
          idCardStatus: newStatus,
          adminRemark: remark,
          updatedAt: now,
        });
      }

      // Create notification for school / Teacher App
      const notifId = 'notif_' + Date.now();
      await setDoc(doc(db, 'notifications', notifId), {
        id: notifId,
        schoolId: req.schoolId,
        schoolName: sch?.schoolName || 'School',
        schoolCode: sch?.schoolCode || '',
        title: `ID Card Request ${newStatus}`,
        message: `ID Card for ${req.studentName} (${req.admissionNumber}) has been marked as ${newStatus}. Remark: ${remark}`,
        ...(eff.importBatchId ? { importBatchId: eff.importBatchId } : {}),
        ...(eff.importSource ? { importSource: eff.importSource } : {}),
        read: false,
        createdAt: now
      });

      // Immutable audit log entry
      await writeActivityLog({
        actor: actorEmail,
        action: `ID_CARD_${newStatus.toUpperCase()}`,
        schoolId: req.schoolId,
        schoolName: sch?.schoolName,
        schoolCode: sch?.schoolCode,
        studentId: req.studentId,
        importBatchId: eff.importBatchId,
        importSource: eff.importSource,
        details: `${sch?.schoolName || req.schoolId}: Marked ID card request for ${req.studentName} (${req.admissionNumber}) as ${newStatus}. Remark: ${remark}`,
      });

      setActionError('');
      setActionSuccess(`Marked ${req.studentName} as ${newStatus}. Live Teacher App updated.`);
      window.setTimeout(() => setActionSuccess(''), 4000);
      setReviewingRequest(null);
      setAdminRemark('');
      onRefresh();
    } catch (err: any) {
      setActionError('Error updating request: ' + (err?.message || 'Permission denied.'));
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleBulkUpdateStatus = async (newStatus: 'Pending' | 'Accepted' | 'Rejected' | 'Generated') => {
    const selectedReqs = filteredRequests.filter(r => selectedIdSet.has(r.id));
    if (selectedReqs.length === 0) return;
    setUpdatingStatus(true);
    setActionError('');
    try {
      const now = new Date().toISOString();
      const remark = bulkRemark.trim() || getDefaultRemark(newStatus);
      const CHUNK_SIZE = 150;

      for (let i = 0; i < selectedReqs.length; i += CHUNK_SIZE) {
        const chunk = selectedReqs.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        for (const req of chunk) {
          batch.update(doc(db, 'idCards', req.id), {
            status: newStatus,
            adminRemark: remark,
            updatedAt: now,
          });
          if (req.studentId) {
            batch.update(doc(db, 'students', req.studentId), {
              idCardStatus: newStatus,
              adminRemark: remark,
              updatedAt: now,
            });
          }
        }
        await batch.commit();
      }

      // Send one live notification per affected school
      const bySchool = new Map<string, IdCardRequest[]>();
      for (const req of selectedReqs) {
        if (!bySchool.has(req.schoolId)) bySchool.set(req.schoolId, []);
        bySchool.get(req.schoolId)!.push(req);
      }
      for (const [schId, list] of bySchool.entries()) {
        const sch = schoolMap.get(schId);
        const notifId = `notif_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        await setDoc(doc(db, 'notifications', notifId), {
          id: notifId,
          schoolId: schId,
          schoolName: sch?.schoolName || 'School',
          schoolCode: sch?.schoolCode || '',
          title: `ID Card Status Updated: ${newStatus}`,
          message: `${list.length} student${list.length === 1 ? '' : 's'} marked as ${newStatus}. Remark: ${remark}`,
          read: false,
          createdAt: now,
        });
        await writeActivityLog({
          actor: actorEmail,
          action: `ID_CARD_${newStatus.toUpperCase()}`,
          schoolId: schId,
          schoolName: sch?.schoolName,
          schoolCode: sch?.schoolCode,
          details: `${sch?.schoolName || schId}: Bulk-marked ${list.length} ID card request${list.length === 1 ? '' : 's'} as ${newStatus}. Remark: ${remark}`,
        });
      }

      setBulkRemark('');
      setSelectedRequestIds([]);
      setActionSuccess(`Updated ${selectedReqs.length} request${selectedReqs.length === 1 ? '' : 's'} to ${newStatus}. Live Teacher App updated.`);
      window.setTimeout(() => setActionSuccess(''), 5000);
      onRefresh();
    } catch (err: any) {
      setActionError('Error bulk-updating requests: ' + (err?.message || 'Permission denied.'));
    } finally {
      setUpdatingStatus(false);
    }
  };

  const getSchoolName = (schoolId: string) => {
    return schoolMap.get(schoolId)?.schoolName || 'Unknown School';
  };

  const activeBatchItems = useMemo(() => {
    if (selectedBatchId === 'ALL' || selectedBatchId === '__LEGACY__') return [];
    return requests.filter(r => {
      const stu = studentMap.get(r.studentId);
      return (r.importBatchId || stu?.importBatchId) === selectedBatchId;
    });
  }, [requests, studentMap, selectedBatchId]);

  return (
    <div className="space-y-6 animate-in">
      <div>
        <h2 className="text-xl font-bold text-slate-900 tracking-tight">ID Card Request Management</h2>
        <p className="text-xs text-slate-500 mt-0.5">Select single or multiple students to Accept, Reject, mark Pending, or Generate ID cards — synced live to the Teacher App.</p>
      </div>

      {actionError && (
        <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3 text-xs flex items-center justify-between gap-2">
          <span>{actionError}</span>
          <button type="button" onClick={() => setActionError('')} className="text-red-500 hover:text-red-800">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {actionSuccess && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl px-4 py-3 text-xs flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            {actionSuccess}
          </span>
          <button type="button" onClick={() => setActionSuccess('')} className="text-emerald-600 hover:text-emerald-900">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Active Batch Banner */}
      {selectedBatchId !== 'ALL' && selectedBatchId !== '__LEGACY__' && (
        <div className="bg-blue-50 border border-blue-200 rounded-2xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <div className="w-8 h-8 bg-[#1D4ED8] text-white rounded-xl flex items-center justify-center shrink-0">
              <Layers className="w-4 h-4" />
            </div>
            <div>
              <p className="font-bold text-[#0F2957]">
                Inspecting Import Batch: <span className="font-mono">{selectedBatchId}</span>
              </p>
              <p className="text-[11px] text-blue-700">
                {activeBatchItems.length} total requests • {activeBatchItems.filter(r => r.status === 'Pending').length} pending • {formatClassesSummary(activeBatchItems)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={clearBatchFilter}
            className="px-3 py-1.5 bg-white hover:bg-blue-100 text-[#1D4ED8] border border-blue-200 rounded-xl text-xs font-semibold flex items-center space-x-1 transition"
          >
            <X className="w-3.5 h-3.5" />
            <span>Clear Batch Filter</span>
          </button>
        </div>
      )}

      {/* Status Tabs + Import Source & Batch Filters */}
      <div className="bg-white p-3 rounded-2xl border border-slate-200 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {(['Pending', 'Accepted', 'Rejected', 'Generated', 'All'] as const).map(tab => {
              const count = tab === 'All' ? scopedRequests.length : scopedRequests.filter(r => r.status === tab).length;
              const isActive = activeTab === tab;
              return (
                <button
                  key={tab}
                  onClick={() => setActiveTab(tab)}
                  className={`px-4 py-2 rounded-xl text-xs font-semibold transition flex items-center space-x-2 ${
                    isActive
                      ? 'bg-[#0F2957] text-white shadow'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <span>{tab}</span>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] ${
                    isActive ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600'
                  }`}>
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center space-x-1.5 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-xl text-xs">
              <Filter className="w-3.5 h-3.5 text-slate-400" />
              <span className="text-slate-500 font-medium">Source:</span>
              <select
                value={selectedImportSource}
                onChange={(e) => setSelectedImportSource(e.target.value)}
                className="bg-transparent font-bold text-slate-800 focus:outline-none cursor-pointer"
              >
                {IMPORT_SOURCE_FILTERS.map(opt => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </div>

            {batchIds.length > 0 && (
              <div className="flex items-center space-x-1.5 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-xl text-xs">
                <Layers className="w-3.5 h-3.5 text-slate-400" />
                <span className="text-slate-500 font-medium">Batch:</span>
                <select
                  value={selectedBatchId}
                  onChange={(e) => setSelectedBatchId(e.target.value)}
                  className="bg-transparent font-bold text-slate-800 focus:outline-none cursor-pointer max-w-[180px]"
                >
                  <option value="ALL">All Batches</option>
                  {batchIds.map(id => (
                    <option key={id} value={id}>{id}</option>
                  ))}
                  <option value="__LEGACY__">No Batch (Single / Legacy)</option>
                </select>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Bulk Action Bar */}
      {selectedRequestIds.length > 0 && (
        <div className="bg-blue-50 border border-blue-200 rounded-2xl px-5 py-3.5 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-xs font-bold text-[#0F2957]">
              {selectedRequestIds.length} Selected
            </span>
            <input
              type="text"
              value={bulkRemark}
              onChange={(e) => setBulkRemark(e.target.value)}
              placeholder="Optional remark / rejection reason..."
              className="px-3 py-1.5 bg-white border border-blue-200 rounded-xl text-xs w-64 sm:w-72 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
            />
            <button
              type="button"
              onClick={() => setSelectedRequestIds([])}
              className="text-xs text-slate-500 hover:text-slate-800 underline"
            >
              Clear
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={updatingStatus}
              onClick={() => handleBulkUpdateStatus('Accepted')}
              className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-xs transition"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Accept</span>
            </button>
            <button
              type="button"
              disabled={updatingStatus}
              onClick={() => handleBulkUpdateStatus('Pending')}
              className="px-3 py-1.5 bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-xs transition"
            >
              <Clock className="w-3.5 h-3.5" />
              <span>Mark Pending</span>
            </button>
            <button
              type="button"
              disabled={updatingStatus}
              onClick={() => handleBulkUpdateStatus('Rejected')}
              className="px-3 py-1.5 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-xs transition"
            >
              <XCircle className="w-3.5 h-3.5" />
              <span>Reject</span>
            </button>
            <button
              type="button"
              disabled={updatingStatus}
              onClick={() => handleBulkUpdateStatus('Generated')}
              className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-xs transition"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Mark Generated</span>
            </button>
          </div>
        </div>
      )}

      {/* Requests Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 text-[11px] font-bold text-slate-500 uppercase tracking-wider border-b border-slate-200">
                <th className="p-4 w-12 text-center">
                  <input
                    type="checkbox"
                    onChange={handleSelectAll}
                    checked={filteredRequests.length > 0 && selectedRequestIds.length === filteredRequests.length}
                    className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4 cursor-pointer"
                  />
                </th>
                <th className="p-4">Photo & Student</th>
                <th className="p-4">School</th>
                <th className="p-4">Class</th>
                <th className="p-4">Import Source</th>
                <th className="p-4">Requested At</th>
                <th className="p-4">Status</th>
                <th className="p-4">Admin Remark</th>
                <th className="p-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filteredRequests.length === 0 ? (
                <tr>
                  <td colSpan={9} className="p-8 text-center text-slate-400">
                    No ID card requests found matching these filters.
                  </td>
                </tr>
              ) : (
                filteredRequests.map(req => {
                  const eff = getEffectiveFields(req);
                  const sourceMeta = getImportSourceMeta(eff.importSource);
                  const photoSrc = eff.student ? getStudentPhotoSrc(eff.student) : '';
                  const showPhoto = Boolean(photoSrc && !brokenPhotoIds[req.id]);
                  return (
                    <tr key={req.id} className="hover:bg-slate-50/80 transition">
                      <td className="p-4 text-center">
                        <input
                          type="checkbox"
                          checked={selectedIdSet.has(req.id)}
                          onChange={() => handleSelectOne(req.id)}
                          className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4 cursor-pointer"
                        />
                      </td>
                      <td className="p-4">
                        <div className="flex items-center gap-3">
                          {showPhoto ? (
                            <img
                              src={photoSrc}
                              alt={req.studentName}
                              loading="lazy"
                              decoding="async"
                              onError={() => setBrokenPhotoIds(prev => ({ ...prev, [req.id]: true }))}
                              className="w-10 h-10 rounded-xl object-cover border border-slate-200 shadow-xs shrink-0 bg-slate-100"
                            />
                          ) : (
                            <div className="w-10 h-10 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400 shrink-0">
                              <User className="w-4 h-4" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="font-bold text-slate-900 truncate">{req.studentName}</p>
                            <p className="text-[10px] text-blue-600">{req.admissionNumber}</p>
                            {eff.photoFileName && (
                              <p className="text-[10px] text-indigo-600 font-mono truncate max-w-[160px]" title={eff.photoFileName}>
                                {eff.photoFileName}
                              </p>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="p-4 font-semibold text-slate-800">{getSchoolName(req.schoolId)}</td>
                      <td className="p-4 font-medium text-slate-700">Class {req.class}</td>
                      <td className="p-4">
                        <div className="flex flex-col items-start gap-1">
                          <span className={`inline-flex items-center space-x-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold ${sourceMeta.badgeClass}`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${sourceMeta.dotClass}`} />
                            <span>{sourceMeta.label}</span>
                          </span>
                          {eff.importBatchId && (
                            <button
                              type="button"
                              onClick={() => setSelectedBatchId(eff.importBatchId!)}
                              title="Filter by this import batch"
                              className="text-[10px] font-mono text-blue-600 hover:text-blue-800 hover:underline max-w-[150px] truncate"
                            >
                              {eff.importBatchId}
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="p-4 text-slate-500">
                        {formatDateOnly(req.requestedAt, 'N/A')}
                      </td>
                      <td className="p-4">
                        <span className={`inline-flex items-center space-x-1 px-2.5 py-1 rounded-full text-[10px] font-bold ${
                          req.status === 'Generated' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' :
                          req.status === 'Accepted' ? 'bg-blue-50 text-blue-700 border border-blue-200' :
                          req.status === 'Rejected' ? 'bg-red-50 text-red-700 border border-red-200' :
                          'bg-amber-50 text-amber-700 border border-amber-200'
                        }`}>
                          {req.status}
                        </span>
                      </td>
                      <td className="p-4 text-slate-600 max-w-xs truncate">
                        {req.adminRemark || 'No remark added'}
                      </td>
                      <td className="p-4 text-right space-x-1.5 whitespace-nowrap">
                        {eff.student && photoSrc && (
                          <button
                            type="button"
                            onClick={() => void downloadSingleStudentPhoto(eff.student!)}
                            className="p-2 text-slate-500 hover:text-emerald-600 hover:bg-white rounded-lg transition"
                            title={`Download Photo (${eff.photoFileName || req.admissionNumber})`}
                          >
                            <Download className="w-4 h-4" />
                          </button>
                        )}
                        {eff.student && (
                          <button
                            type="button"
                            onClick={() => setPreviewStudent(eff.student!)}
                            className="p-2 text-slate-500 hover:text-blue-600 hover:bg-white rounded-lg transition"
                            title="Preview CR80 ID Card"
                          >
                            <Printer className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setReviewingRequest(req);
                            setAdminRemark(req.adminRemark || '');
                          }}
                          className="bg-blue-50 text-[#1D4ED8] hover:bg-blue-100 font-semibold px-3 py-1.5 rounded-lg transition"
                        >
                          Review
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Review Modal */}
      {reviewingRequest && (() => {
        const eff = getEffectiveFields(reviewingRequest);
        const sourceMeta = getImportSourceMeta(eff.importSource);
        const revPhotoSrc = eff.student ? getStudentPhotoSrc(eff.student) : '';
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F2957]/60 p-3 sm:p-6">
            <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full max-h-[90vh] flex flex-col overflow-hidden border border-slate-200 animate-in">
              <div className="shrink-0 bg-gradient-to-r from-[#0F2957] to-[#1D4ED8] px-6 py-4 text-white flex items-center justify-between">
                <h3 className="text-base font-bold">Review ID Card Request</h3>
                <button
                  type="button"
                  onClick={() => setReviewingRequest(null)}
                  className="text-white/80 hover:text-white p-1 rounded-lg hover:bg-white/10"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto smooth-scroll p-6 space-y-4">
                <div className="flex items-center gap-3.5">
                  {revPhotoSrc ? (
                    <img
                      src={revPhotoSrc}
                      alt={reviewingRequest.studentName}
                      className="w-16 h-16 rounded-2xl object-cover border border-slate-200 shadow-xs shrink-0"
                    />
                  ) : (
                    <div className="w-16 h-16 rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400 shrink-0">
                      <User className="w-7 h-7" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="text-xs text-slate-400 uppercase font-semibold">{getSchoolName(reviewingRequest.schoolId)}</p>
                    <p className="text-sm font-bold text-slate-900 truncate">{reviewingRequest.studentName} ({reviewingRequest.admissionNumber})</p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <span className={`inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${sourceMeta.badgeClass}`}>
                        <span>{sourceMeta.label}</span>
                      </span>
                      {eff.importBatchId && (
                        <span className="text-[10px] font-mono bg-slate-100 text-slate-700 px-2 py-0.5 rounded-md border border-slate-200">
                          Batch: {eff.importBatchId}
                        </span>
                      )}
                      {eff.photoFileName && (
                        <span className="text-[10px] font-mono bg-indigo-50 text-indigo-700 px-2 py-0.5 rounded-md border border-indigo-200">
                          {eff.photoFileName}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                    Admin Remark / Rejection Reason
                  </label>
                  <textarea
                    rows={3}
                    value={adminRemark}
                    onChange={(e) => setAdminRemark(e.target.value)}
                    placeholder="Enter remarks or reason if rejecting..."
                    className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2">
                  <button
                    type="button"
                    disabled={updatingStatus}
                    onClick={() => handleUpdateStatus(reviewingRequest, 'Accepted')}
                    className="bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-medium py-2.5 rounded-xl text-xs shadow transition flex items-center justify-center space-x-1"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Accept</span>
                  </button>
                  <button
                    type="button"
                    disabled={updatingStatus}
                    onClick={() => handleUpdateStatus(reviewingRequest, 'Pending')}
                    className="bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white font-medium py-2.5 rounded-xl text-xs shadow transition flex items-center justify-center space-x-1"
                  >
                    <Clock className="w-3.5 h-3.5" />
                    <span>Pending</span>
                  </button>
                  <button
                    type="button"
                    disabled={updatingStatus}
                    onClick={() => handleUpdateStatus(reviewingRequest, 'Rejected')}
                    className="bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-medium py-2.5 rounded-xl text-xs shadow transition flex items-center justify-center space-x-1"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    <span>Reject</span>
                  </button>
                  <button
                    type="button"
                    disabled={updatingStatus}
                    onClick={() => handleUpdateStatus(reviewingRequest, 'Generated')}
                    className="bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-medium py-2.5 rounded-xl text-xs shadow transition flex items-center justify-center space-x-1"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Generate</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* CR80 ID Card Preview Modal */}
      {previewStudent && (() => {
        const stuSchool = schoolMap.get(previewStudent.schoolId);
        const cardPhotoSrc = getStudentPhotoSrc(previewStudent);
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F2957]/60 p-3 sm:p-6">
            <div className="bg-white rounded-2xl shadow-2xl max-w-sm w-full max-h-[92vh] flex flex-col overflow-hidden border border-slate-200 animate-in">
              <div className="shrink-0 bg-gradient-to-r from-[#0F2957] to-[#1D4ED8] px-6 py-3 text-white flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider">CR80 ID Card Preview</h3>
                <button
                  type="button"
                  onClick={() => setPreviewStudent(null)}
                  className="text-white/80 hover:text-white p-1 rounded-lg hover:bg-white/10"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto smooth-scroll p-6 flex flex-col items-center">
                {/* CR80 ID Card Front Preview */}
                <div className="w-[300px] h-[480px] bg-gradient-to-b from-[#0F2957] to-[#1D4ED8] text-white rounded-2xl shadow-2xl p-5 flex flex-col justify-between relative overflow-hidden border-2 border-blue-400/40">
                  <div className="absolute -right-12 -top-12 w-36 h-36 bg-white/10 rounded-full blur-xl pointer-events-none" />

                  <div className="text-center space-y-1">
                    {stuSchool?.logoUrl && (
                      <img
                        src={stuSchool.logoUrl}
                        alt={stuSchool.schoolName}
                        className="w-10 h-10 rounded-full object-cover mx-auto border border-white/50 mb-1"
                      />
                    )}
                    <span className="text-[9px] uppercase tracking-widest text-blue-200 font-bold">Student Identity Card</span>
                    <h4 className="text-sm font-extrabold tracking-tight uppercase">
                      {stuSchool?.schoolName || 'School Name'}
                    </h4>
                    <p className="text-[9px] text-blue-200">
                      Academic Session {stuSchool?.academicSession || '—'}
                    </p>
                  </div>

                  <div className="my-auto flex flex-col items-center space-y-3">
                    <div className="w-28 h-28 rounded-2xl overflow-hidden border-4 border-white/80 shadow-xl bg-white flex items-center justify-center">
                      {cardPhotoSrc ? (
                        <img
                          src={cardPhotoSrc}
                          alt={previewStudent.studentName}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <User className="w-12 h-12 text-slate-300" />
                      )}
                    </div>
                    <div className="text-center">
                      <h3 className="text-base font-extrabold text-white leading-tight">{previewStudent.studentName}</h3>
                      <p className="text-xs font-semibold text-blue-200 mt-0.5">Admission: {previewStudent.admissionNumber || '—'}</p>
                    </div>
                  </div>

                  <div className="bg-white/10 backdrop-blur-md rounded-xl p-3 grid grid-cols-2 gap-2 text-[11px] border border-white/20">
                    <div>
                      <span className="text-blue-200 block text-[9px] uppercase">Class & Sec</span>
                      <span className="font-bold">{previewStudent.class || '—'}{previewStudent.section ? ` - ${previewStudent.section}` : ''}</span>
                    </div>
                    <div>
                      <span className="text-blue-200 block text-[9px] uppercase">Roll No</span>
                      <span className="font-bold">{previewStudent.rollNumber || '—'}</span>
                    </div>
                    <div>
                      <span className="text-blue-200 block text-[9px] uppercase">Blood Group</span>
                      <span className="font-bold">{previewStudent.bloodGroup || '—'}</span>
                    </div>
                    <div>
                      <span className="text-blue-200 block text-[9px] uppercase">Parent Contact</span>
                      <span className="font-bold text-[10px]">{previewStudent.parentMobile || '—'}</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-white/20 text-[9px] text-blue-200">
                    <span>Authorized Signature</span>
                    <span>Principal Stamp</span>
                  </div>
                </div>

                <button
                  onClick={() => window.print()}
                  className="mt-6 w-full bg-[#1D4ED8] hover:bg-blue-700 text-white font-medium py-2.5 rounded-xl text-xs shadow transition flex items-center justify-center space-x-2"
                >
                  <Printer className="w-4 h-4" />
                  <span>Print / Export ID Card</span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
