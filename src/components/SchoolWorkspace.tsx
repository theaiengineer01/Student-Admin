import React, { useDeferredValue, useMemo, useState } from 'react';
import { IdCardRequest, School, SchoolFormConfig, Student } from '../types';
import {
  Search,
  FileSpreadsheet,
  FileText,
  Archive,
  RotateCcw,
  XCircle,
  Eye,
  Edit3,
  ArrowLeft,
  Image as ImageIcon,
  Layers,
  CreditCard,
  X,
  User,
  SlidersHorizontal,
  CheckCircle2,
  AlertTriangle,
  UserPlus,
  Download,
  Clock,
  Printer,
  Upload,
  Trash2,
} from 'lucide-react';
import {
  buildStudentPhotoFilenameMap,
  downloadSingleStudentPhoto,
  exportStudentsToExcel,
  exportStudentsToCSV,
  downloadStudentPhotosZip,
} from '../utils/exportUtils';
import {
  formatClassesSummary,
  getImportSourceMeta,
  getStudentPhotoSrc,
  IMPORT_SOURCE_FILTERS,
  normalizeImportSource,
} from '../utils/importUtils';
import { resolveSchoolFormConfig, toLegacyEnabledFields } from '../utils/formConfigUtils';
import { uploadStudentPhoto } from '../utils/studentUploadUtils';
import { FormFieldControls } from './FormFieldControls';
import { AddStudentModal } from './AddStudentModal';
import { collection, doc, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import { db, writeActivityLog } from '../firebase';

interface SchoolWorkspaceProps {
  school: School;
  students: Student[];
  requests: IdCardRequest[];
  actorEmail: string;
  onBack: () => void;
  onRefresh: () => void;
  onInspectBatchRequests?: (batchId: string) => void;
}

export const SchoolWorkspace: React.FC<SchoolWorkspaceProps> = ({
  school,
  students,
  requests,
  actorEmail,
  onBack,
  onRefresh,
  onInspectBatchRequests
}) => {
  const [showArchived, setShowArchived] = useState(false);
  const schoolStudents = useMemo(
    () => students.filter(s => s.schoolId === school.id && (showArchived ? Boolean(s.archived) : !s.archived)),
    [students, school.id, showArchived]
  );

  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearch = useDeferredValue(searchQuery);
  const [selectedClass, setSelectedClass] = useState('All');
  const [selectedSection, setSelectedSection] = useState('All');
  const [selectedStatus, setSelectedStatus] = useState('All');
  const [selectedImportSource, setSelectedImportSource] = useState('ALL');
  const [selectedBatchId, setSelectedBatchId] = useState('ALL');
  const [groupByBatch, setGroupByBatch] = useState(false);
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [viewingStudent, setViewingStudent] = useState<Student | null>(null);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [editForm, setEditForm] = useState<Partial<Student>>({});
  const [editPhotoFile, setEditPhotoFile] = useState<File | null>(null);
  const [editPhotoPreview, setEditPhotoPreview] = useState<string>('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [editModalError, setEditModalError] = useState('');
  const [zipping, setZipping] = useState(false);
  const [downloadingPhotoId, setDownloadingPhotoId] = useState<string | null>(null);
  const [brokenPhotoIds, setBrokenPhotoIds] = useState<Record<string, boolean>>({});
  const [bulkRemark, setBulkRemark] = useState('');
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [viewRemark, setViewRemark] = useState('');
  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');
  const [showFormConfigModal, setShowFormConfigModal] = useState(false);
  const [draftFormConfig, setDraftFormConfig] = useState<SchoolFormConfig>(() =>
    resolveSchoolFormConfig(school)
  );
  const [savingFormConfig, setSavingFormConfig] = useState(false);
  const [formConfigError, setFormConfigError] = useState('');
  const [addStudentMode, setAddStudentMode] = useState<'single' | 'combo' | null>(null);
  const [confirmDeleteStudents, setConfirmDeleteStudents] = useState(false);
  const [deletingStudents, setDeletingStudents] = useState(false);

  const handleBulkDeleteStudents = async () => {
    const targetList = filteredStudents.filter(s => selectedIdSet.has(s.id));
    if (targetList.length === 0) return;
    setDeletingStudents(true);
    setActionError('');
    try {
      const CHUNK_SIZE = 150;
      for (let i = 0; i < targetList.length; i += CHUNK_SIZE) {
        const chunk = targetList.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        for (const stu of chunk) {
          batch.delete(doc(db, 'students', stu.id));
          const linkedCards = requestsByStudentId.get(stu.id) || [];
          for (const card of linkedCards) {
            batch.delete(doc(db, 'idCards', card.id));
          }
        }
        await batch.commit();
      }

      await writeActivityLog({
        actor: actorEmail,
        action: 'STUDENTS_DELETED_BY_ADMIN',
        schoolId: school.id,
        schoolName: school.schoolName,
        schoolCode: school.schoolCode,
        details: `Admin deleted ${targetList.length} student records in ${school.schoolName}.`,
      });

      setSelectedStudentIds([]);
      setConfirmDeleteStudents(false);
      setActionSuccess(`Successfully deleted ${targetList.length} student record${targetList.length === 1 ? '' : 's'}.`);
      window.setTimeout(() => setActionSuccess(''), 4000);
      onRefresh();
    } catch (err: any) {
      setActionError('Error deleting students: ' + (err?.message || 'Permission denied.'));
    } finally {
      setDeletingStudents(false);
    }
  };

  const selectedIdSet = useMemo(() => new Set(selectedStudentIds), [selectedStudentIds]);

  const requestsByStudentId = useMemo(() => {
    const map = new Map<string, IdCardRequest[]>();
    for (const r of requests) {
      if (r.schoolId !== school.id || !r.studentId) continue;
      if (!map.has(r.studentId)) map.set(r.studentId, []);
      map.get(r.studentId)!.push(r);
    }
    return map;
  }, [requests, school.id]);

  const sourceCounts = useMemo(() => {
    const counts: Record<string, number> = { ALL: schoolStudents.length };
    for (const s of schoolStudents) {
      const src = normalizeImportSource(s.importSource);
      counts[src] = (counts[src] || 0) + 1;
    }
    return counts;
  }, [schoolStudents]);

  // Extract distinct classes, sections, and import batches
  const classes = useMemo(
    () => Array.from(new Set(schoolStudents.map(s => s.class).filter(Boolean))).sort(),
    [schoolStudents]
  );
  const sections = useMemo(
    () => Array.from(new Set(schoolStudents.map(s => s.section).filter(Boolean))).sort(),
    [schoolStudents]
  );
  const batchIds = useMemo(
    () => Array.from(new Set(schoolStudents.map(s => s.importBatchId).filter((id): id is string => Boolean(id && id.trim())))).sort(),
    [schoolStudents]
  );

  const filteredStudents = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return schoolStudents.filter(s => {
      const matchesSearch =
        !q ||
        (s.studentName || '').toLowerCase().includes(q) ||
        (s.admissionNumber || '').toLowerCase().includes(q) ||
        (s.rollNumber || '').toLowerCase().includes(q) ||
        (s.importBatchId || '').toLowerCase().includes(q) ||
        (s.photoFileName || '').toLowerCase().includes(q);
      const matchesClass = selectedClass === 'All' || s.class === selectedClass;
      const matchesSection = selectedSection === 'All' || s.section === selectedSection;
      const matchesStatus = selectedStatus === 'All' || s.idCardStatus === selectedStatus;
      const matchesSource =
        selectedImportSource === 'ALL' ||
        normalizeImportSource(s.importSource) === selectedImportSource;
      const matchesBatch =
        selectedBatchId === 'ALL' ||
        (selectedBatchId === '__LEGACY__' ? !s.importBatchId : s.importBatchId === selectedBatchId);
      return matchesSearch && matchesClass && matchesSection && matchesStatus && matchesSource && matchesBatch;
    });
  }, [schoolStudents, deferredSearch, selectedClass, selectedSection, selectedStatus, selectedImportSource, selectedBatchId]);

  const photoFilenameMap = useMemo(
    () => buildStudentPhotoFilenameMap(filteredStudents),
    [filteredStudents]
  );

  const groupedStudents = useMemo(() => {
    if (!groupByBatch) return [];
    const groups = new Map<string, Student[]>();
    for (const stu of filteredStudents) {
      const key = stu.importBatchId?.trim() || '__LEGACY__';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(stu);
    }
    return Array.from(groups.entries()).sort(([a], [b]) => {
      if (a === '__LEGACY__') return 1;
      if (b === '__LEGACY__') return -1;
      return b.localeCompare(a);
    });
  }, [filteredStudents, groupByBatch]);

  const handleSelectAll = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.checked) {
      setSelectedStudentIds(filteredStudents.map(s => s.id));
    } else {
      setSelectedStudentIds([]);
    }
  };

  const handleSelectOne = (id: string) => {
    if (selectedStudentIds.includes(id)) {
      setSelectedStudentIds(selectedStudentIds.filter(i => i !== id));
    } else {
      setSelectedStudentIds([...selectedStudentIds, id]);
    }
  };

  const handleSelectBatch = (batchList: Student[]) => {
    const ids = batchList.map(s => s.id);
    const allSelected = ids.every(id => selectedStudentIds.includes(id));
    if (allSelected) {
      setSelectedStudentIds(selectedStudentIds.filter(id => !ids.includes(id)));
    } else {
      setSelectedStudentIds(Array.from(new Set([...selectedStudentIds, ...ids])));
    }
  };

  const handleExportExcel = () => {
    const listToExport = selectedStudentIds.length > 0
      ? filteredStudents.filter(s => selectedStudentIds.includes(s.id))
      : filteredStudents;
    exportStudentsToExcel(listToExport, school);
  };

  const handleExportCSV = () => {
    const listToExport = selectedStudentIds.length > 0
      ? filteredStudents.filter(s => selectedStudentIds.includes(s.id))
      : filteredStudents;
    exportStudentsToCSV(listToExport, school);
  };

  const handleDownloadZip = async () => {
    setZipping(true);
    try {
      const listToExport = selectedStudentIds.length > 0
        ? filteredStudents.filter(s => selectedStudentIds.includes(s.id))
        : filteredStudents;
      await downloadStudentPhotosZip(listToExport, school);
    } catch (err: any) {
      setActionError('Error downloading photo package: ' + (err?.message || 'Unknown error.'));
    } finally {
      setZipping(false);
    }
  };

  const handleDownloadSinglePhoto = async (stu: Student) => {
    const photoMeta = photoFilenameMap.get(stu.id);
    setDownloadingPhotoId(stu.id);
    setActionError('');
    try {
      await downloadSingleStudentPhoto(stu, photoMeta?.fullName || undefined);
    } catch (err: any) {
      setActionError('Error downloading student photo: ' + (err?.message || 'Unable to fetch photo.'));
    } finally {
      setDownloadingPhotoId(null);
    }
  };

  const handleStatusUpdate = async (
    targetList: Student[],
    newStatus: 'Pending' | 'Accepted' | 'Rejected' | 'Generated',
    customRemark?: string
  ) => {
    if (targetList.length === 0) return;
    setUpdatingStatus(true);
    setActionError('');
    try {
      const now = new Date().toISOString();
      const defaultRemark =
        newStatus === 'Accepted'
          ? 'Approved by Admin'
          : newStatus === 'Rejected'
            ? 'Rejected by Admin'
            : newStatus === 'Pending'
              ? 'Marked Pending for review by Admin'
              : 'ID Card printed & generated';
      const remark = (customRemark || '').trim() || defaultRemark;

      const CHUNK_SIZE = 120;
      for (let i = 0; i < targetList.length; i += CHUNK_SIZE) {
        const chunk = targetList.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        for (const stu of chunk) {
          batch.update(doc(db, 'students', stu.id), {
            idCardStatus: newStatus,
            adminRemark: remark,
            updatedAt: now,
          });

          const existingCards = requestsByStudentId.get(stu.id) || [];
          if (existingCards.length > 0) {
            for (const card of existingCards) {
              batch.update(doc(db, 'idCards', card.id), {
                status: newStatus,
                adminRemark: remark,
                updatedAt: now,
              });
            }
          } else {
            const cardId = `card_${stu.id}`;
            batch.set(
              doc(collection(db, 'idCards'), cardId),
              {
                id: cardId,
                schoolId: school.id,
                schoolName: school.schoolName,
                studentId: stu.id,
                studentName: stu.studentName || '',
                admissionNumber: stu.admissionNumber || '',
                class: stu.class || '',
                status: newStatus,
                adminRemark: remark,
                ...(stu.importBatchId ? { importBatchId: stu.importBatchId } : {}),
                ...(stu.importSource ? { importSource: stu.importSource } : {}),
                ...(stu.photoFileName ? { photoFileName: stu.photoFileName } : {}),
                requestedAt: now,
                updatedAt: now,
              },
              { merge: true }
            );
          }
        }
        await batch.commit();
      }

      const notifId = `notif_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const namesPreview =
        targetList.length === 1
          ? `${targetList[0].studentName} (${targetList[0].admissionNumber || targetList[0].id})`
          : `${targetList.length} students`;

      await setDoc(doc(db, 'notifications', notifId), {
        id: notifId,
        schoolId: school.id,
        schoolName: school.schoolName,
        schoolCode: school.schoolCode,
        title: `ID Card Status Updated: ${newStatus}`,
        message: `${namesPreview} in ${school.schoolName} marked as ${newStatus}. Remark: ${remark}`,
        read: false,
        createdAt: now,
      });

      await writeActivityLog({
        actor: actorEmail,
        action: `ID_CARD_${newStatus.toUpperCase()}`,
        schoolId: school.id,
        schoolName: school.schoolName,
        schoolCode: school.schoolCode,
        studentId: targetList.length === 1 ? targetList[0].id : undefined,
        details: `${school.schoolName}: Marked ${namesPreview} as ${newStatus}. Remark: ${remark}`,
      });

      if (viewingStudent && targetList.some(t => t.id === viewingStudent.id)) {
        setViewingStudent({ ...viewingStudent, idCardStatus: newStatus, adminRemark: remark });
      }
      setBulkRemark('');
      setSelectedStudentIds([]);
      setActionSuccess(
        `Marked ${targetList.length} student${targetList.length === 1 ? '' : 's'} as ${newStatus}. Live Teacher App updated.`
      );
      window.setTimeout(() => setActionSuccess(''), 5000);
      onRefresh();
    } catch (err: any) {
      setActionError('Error updating student ID status: ' + (err?.message || 'Permission denied.'));
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleToggleArchive = async (stu: Student) => {
    const nextArchived = !stu.archived;
    try {
      await updateDoc(doc(db, 'students', stu.id), {
        archived: nextArchived,
        updatedAt: new Date().toISOString(),
      });
      await writeActivityLog({
        actor: actorEmail,
        action: nextArchived ? 'STUDENT_ARCHIVED' : 'STUDENT_RESTORED',
        schoolId: school.id,
        schoolName: school.schoolName,
        schoolCode: school.schoolCode,
        studentId: stu.id,
        details: `${nextArchived ? 'Archived' : 'Restored'} student ${stu.studentName} (${stu.admissionNumber || stu.id}) in ${school.schoolName}.`,
      });
      setActionError('');
      onRefresh();
    } catch (err: any) {
      setActionError('Error updating student archive state: ' + (err?.message || 'Permission denied.'));
    }
  };

  const handleOpenEdit = (stu: Student) => {
    setEditingStudent(stu);
    setEditModalError('');
    setEditPhotoFile(null);
    setEditPhotoPreview(getStudentPhotoSrc(stu));
    setEditForm({
      studentName: stu.studentName || '',
      admissionNumber: stu.admissionNumber || '',
      class: stu.class || '',
      section: stu.section || '',
      rollNumber: stu.rollNumber || '',
      academicSession: stu.academicSession || school.academicSession || '',
      gender: stu.gender || '',
      fatherName: stu.fatherName || '',
      motherName: stu.motherName || '',
      parentMobile: stu.parentMobile || '',
      dob: stu.dob || '',
      bloodGroup: stu.bloodGroup || '',
      address: stu.address || '',
      photoFileName: stu.photoFileName || '',
      idCardStatus: stu.idCardStatus || 'Pending',
      adminRemark: stu.adminRemark || '',
    });
  };

  const handleSelectEditPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (editPhotoPreview && editPhotoPreview.startsWith('blob:')) {
      URL.revokeObjectURL(editPhotoPreview);
    }
    setEditPhotoFile(file);
    setEditPhotoPreview(URL.createObjectURL(file));
    if (!editForm.photoFileName) {
      setEditForm(prev => ({ ...prev, photoFileName: file.name }));
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStudent) return;
    setSavingEdit(true);
    setEditModalError('');
    try {
      const now = new Date().toISOString();
      const nextPayload: Record<string, any> = {
        ...editForm,
        updatedAt: now,
      };

      if (editPhotoFile) {
        const uploaded = await uploadStudentPhoto(
          school.id,
          editingStudent.id,
          editPhotoFile,
          editForm.photoFileName || editPhotoFile.name
        );
        nextPayload.photoUrl = uploaded.photoUrl;
        nextPayload.photoFileName = uploaded.photoFileName;
      }

      await updateDoc(doc(db, 'students', editingStudent.id), nextPayload);

      // Sync linked idCards docs if name/class/admission/status changed
      const existingCards = requestsByStudentId.get(editingStudent.id) || [];
      for (const card of existingCards) {
        await updateDoc(doc(db, 'idCards', card.id), {
          studentName: editForm.studentName || editingStudent.studentName,
          admissionNumber: editForm.admissionNumber || editingStudent.admissionNumber || '',
          class: editForm.class || editingStudent.class || '',
          status: (editForm.idCardStatus as IdCardRequest['status']) || editingStudent.idCardStatus || 'Pending',
          adminRemark: editForm.adminRemark || '',
          photoFileName: nextPayload.photoFileName || editForm.photoFileName || '',
          updatedAt: now,
        });
      }

      await writeActivityLog({
        actor: actorEmail,
        action: 'STUDENT_UPDATED',
        schoolId: school.id,
        schoolName: school.schoolName,
        schoolCode: school.schoolCode,
        studentId: editingStudent.id,
        importBatchId: editingStudent.importBatchId,
        details: `Updated record for ${editForm.studentName || editingStudent.studentName} (${editForm.admissionNumber || editingStudent.admissionNumber}) in ${school.schoolName}.`,
      });
      if (editPhotoPreview && editPhotoPreview.startsWith('blob:')) {
        URL.revokeObjectURL(editPhotoPreview);
      }
      setEditPhotoFile(null);
      setEditingStudent(null);
      setActionError('');
      setActionSuccess(`Saved changes for ${editForm.studentName || editingStudent.studentName}.`);
      window.setTimeout(() => setActionSuccess(''), 4000);
      onRefresh();
    } catch (err: any) {
      setEditModalError('Error updating student: ' + (err?.message || 'Permission denied.'));
    } finally {
      setSavingEdit(false);
    }
  };

  const handleOpenFormConfig = () => {
    setDraftFormConfig(resolveSchoolFormConfig(school));
    setFormConfigError('');
    setShowFormConfigModal(true);
  };

  const handleSaveFormConfig = async () => {
    setSavingFormConfig(true);
    setFormConfigError('');
    try {
      const payloadFormConfig: SchoolFormConfig = {
        enabledFields: { ...draftFormConfig.enabledFields },
        adminLockedFields: { ...draftFormConfig.adminLockedFields },
        allowTeacherToggle: Boolean(draftFormConfig.allowTeacherToggle),
      };
      await updateDoc(doc(db, 'schools', school.id), {
        formConfig: payloadFormConfig,
        enabledFields: toLegacyEnabledFields(payloadFormConfig.enabledFields),
        updatedAt: serverTimestamp(),
      });
      await writeActivityLog({
        actor: actorEmail,
        action: 'SCHOOL_FORM_CONFIG_UPDATED',
        schoolId: school.id,
        details: `Updated 14-field student formConfig (allowTeacherToggle: ${payloadFormConfig.allowTeacherToggle}) for ${school.schoolName}.`,
      });
      setShowFormConfigModal(false);
      setActionSuccess(`Saved student form field controls for ${school.schoolName}.`);
      setTimeout(() => setActionSuccess(''), 4000);
      onRefresh();
    } catch (err: any) {
      setFormConfigError(err?.message || 'Failed to save form field controls.');
    } finally {
      setSavingFormConfig(false);
    }
  };

  const hasActiveFilters =
    selectedClass !== 'All' ||
    selectedSection !== 'All' ||
    selectedStatus !== 'All' ||
    selectedImportSource !== 'ALL' ||
    selectedBatchId !== 'ALL' ||
    searchQuery.trim() !== '';

  const clearFilters = () => {
    setSearchQuery('');
    setSelectedClass('All');
    setSelectedSection('All');
    setSelectedStatus('All');
    setSelectedImportSource('ALL');
    setSelectedBatchId('ALL');
  };

  const renderStudentRow = (stu: Student) => {
    const isSelected = selectedIdSet.has(stu.id);
    const sourceMeta = getImportSourceMeta(stu.importSource);
    const photoSrc = getStudentPhotoSrc(stu);
    const showPhoto = Boolean(photoSrc && !brokenPhotoIds[stu.id]);
    const photoMeta = photoFilenameMap.get(stu.id);
    const displayPhotoFile = photoMeta?.fullName || stu.photoFileName || '';

    return (
      <tr key={stu.id} className="hover:bg-slate-50/80 transition-colors">
        <td className="p-4 text-center">
          <input
            type="checkbox"
            checked={isSelected}
            onChange={() => handleSelectOne(stu.id)}
            className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4 cursor-pointer"
          />
        </td>
        <td className="p-4">
          <div className="flex items-center space-x-3">
            {showPhoto ? (
              <img
                src={photoSrc}
                alt={stu.studentName}
                loading="lazy"
                decoding="async"
                onError={() => setBrokenPhotoIds(prev => ({ ...prev, [stu.id]: true }))}
                className="w-11 h-11 rounded-xl object-cover border border-slate-200 shadow-sm shrink-0 bg-slate-100"
              />
            ) : (
              <div className="w-11 h-11 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400 shrink-0">
                <User className="w-5 h-5" />
              </div>
            )}
            <div className="min-w-0">
              <p className="font-bold text-slate-900 truncate">{stu.studentName}</p>
              <p className="text-[10px] text-slate-500">DOB: {stu.dob || 'N/A'}</p>
              {displayPhotoFile && (
                <p
                  className="text-[10px] text-indigo-600 font-mono truncate max-w-[180px]"
                  title={`Photo File: ${displayPhotoFile}`}
                >
                  {displayPhotoFile}
                </p>
              )}
            </div>
          </div>
        </td>
        <td className="p-4 font-semibold text-slate-700">{stu.admissionNumber}</td>
        <td className="p-4 font-medium text-slate-800">{stu.class} - {stu.section}</td>
        <td className="p-4 text-slate-600">{stu.rollNumber}</td>
        <td className="p-4 text-slate-600">{stu.parentMobile}</td>
        <td className="p-4">
          <div className="flex flex-col items-start gap-1">
            <span className={`inline-flex items-center space-x-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold ${sourceMeta.badgeClass}`}>
              <span className={`w-1.5 h-1.5 rounded-full ${sourceMeta.dotClass}`} />
              <span>{sourceMeta.label}</span>
            </span>
            {stu.importBatchId && (
              <button
                type="button"
                onClick={() => setSelectedBatchId(stu.importBatchId!)}
                title="Filter by this import batch"
                className="text-[10px] font-mono text-blue-600 hover:text-blue-800 hover:underline max-w-[140px] truncate"
              >
                {stu.importBatchId}
              </button>
            )}
          </div>
        </td>
        <td className="p-4 text-slate-600">{stu.addedByTeacher}</td>
        <td className="p-4">
          <div className="flex flex-col items-start gap-0.5">
            <span className={`inline-flex items-center space-x-1 px-2.5 py-1 rounded-full text-[10px] font-bold ${
              stu.idCardStatus === 'Generated' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' :
              stu.idCardStatus === 'Accepted' ? 'bg-blue-50 text-blue-700 border border-blue-200' :
              stu.idCardStatus === 'Rejected' ? 'bg-red-50 text-red-700 border border-red-200' :
              'bg-amber-50 text-amber-700 border border-amber-200'
            }`}>
              {stu.idCardStatus || 'Pending'}
            </span>
            {stu.adminRemark && (
              <span className="text-[10px] text-slate-400 truncate max-w-[130px]" title={stu.adminRemark}>
                {stu.adminRemark}
              </span>
            )}
          </div>
        </td>
        <td className="p-4 text-right space-x-1 whitespace-nowrap">
          {photoSrc && (
            <button
              type="button"
              disabled={downloadingPhotoId === stu.id}
              onClick={() => handleDownloadSinglePhoto(stu)}
              className="p-2 text-slate-500 hover:text-emerald-600 hover:bg-white rounded-lg transition disabled:opacity-50"
              title={`Download Photo (${displayPhotoFile || 'Photo.jpg'})`}
            >
              <Download className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setViewingStudent(stu);
              setViewRemark(stu.adminRemark || '');
            }}
            className="p-2 text-slate-500 hover:text-blue-600 hover:bg-white rounded-lg transition"
            title="View Full Record & Status"
          >
            <Eye className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => handleOpenEdit(stu)}
            className="p-2 text-slate-500 hover:text-indigo-600 hover:bg-white rounded-lg transition"
            title="Edit Student"
          >
            <Edit3 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => handleToggleArchive(stu)}
            className={`p-2 hover:bg-white rounded-lg transition ${
              stu.archived ? 'text-emerald-600 hover:text-emerald-700' : 'text-slate-500 hover:text-red-600'
            }`}
            title={stu.archived ? 'Restore Student' : 'Archive Student'}
          >
            {stu.archived ? <RotateCcw className="w-4 h-4" /> : <Archive className="w-4 h-4" />}
          </button>
        </td>
      </tr>
    );
  };

  return (
    <div className="space-y-6 animate-in">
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
      {/* School Header Banner */}
      <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div className="flex items-center space-x-4">
          <button
            onClick={onBack}
            className="w-10 h-10 rounded-xl bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-700 transition"
            title="Back to Schools"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          {school.logoUrl ? (
            <img
              src={school.logoUrl}
              alt={school.schoolName}
              className="w-14 h-14 rounded-2xl object-cover border border-slate-200 shadow-sm"
            />
          ) : (
            <div className="w-14 h-14 rounded-2xl bg-blue-50 text-[#0F2957] border border-blue-200 flex items-center justify-center font-bold text-lg shrink-0">
              {(school.schoolName || 'S').slice(0, 2).toUpperCase()}
            </div>
          )}
          <div>
            <div className="flex items-center space-x-2">
              <h2 className="text-xl font-bold text-slate-900 tracking-tight">{school.schoolName}</h2>
              <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200">
                {school.status}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Code: <strong className="text-slate-800">{school.schoolCode}</strong> • Session: {school.academicSession} • District: {school.district}
            </p>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setAddStudentMode('single')}
            className="bg-[#1D4ED8] hover:bg-blue-700 text-white font-semibold px-4 py-2 rounded-xl text-xs shadow transition flex items-center space-x-1.5"
          >
            <UserPlus className="w-4 h-4" />
            <span>Add Student</span>
          </button>
          <button
            type="button"
            onClick={() => setAddStudentMode('combo')}
            className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold px-4 py-2 rounded-xl text-xs shadow transition flex items-center space-x-1.5"
          >
            <Layers className="w-4 h-4" />
            <span>Combo (Excel + Photos)</span>
          </button>
          <button
            type="button"
            onClick={handleOpenFormConfig}
            className="bg-white hover:bg-slate-50 text-[#0F2957] border border-slate-200 font-semibold px-4 py-2 rounded-xl text-xs shadow-sm transition flex items-center space-x-1.5"
          >
            <SlidersHorizontal className="w-4 h-4 text-[#1D4ED8]" />
            <span>Form Fields</span>
          </button>
          <button
            type="button"
            onClick={handleExportExcel}
            className="bg-emerald-600 hover:bg-emerald-700 text-white font-medium px-4 py-2 rounded-xl text-xs shadow transition flex items-center space-x-1.5"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Export Excel</span>
          </button>
          <button
            type="button"
            onClick={handleExportCSV}
            className="bg-blue-600 hover:bg-blue-700 text-white font-medium px-4 py-2 rounded-xl text-xs shadow transition flex items-center space-x-1.5"
          >
            <FileText className="w-4 h-4" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadZip}
            disabled={zipping}
            className="bg-[#0F2957] hover:bg-blue-900 disabled:opacity-60 text-white font-medium px-4 py-2 rounded-xl text-xs shadow transition flex items-center space-x-1.5"
          >
            <ImageIcon className="w-4 h-4" />
            <span>{zipping ? 'Packaging ZIP...' : 'Download HD Photos ZIP'}</span>
          </button>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm space-y-3">
        <div className="flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
          <div className="relative w-full lg:w-80">
            <Search className="absolute left-3.5 top-2.5 w-4 h-4 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name, admission no, batch ID, photo file..."
              className="w-full pl-10 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center space-x-1.5 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-xl text-xs">
              <span className="text-slate-500 font-medium">Class:</span>
              <select
                value={selectedClass}
                onChange={(e) => setSelectedClass(e.target.value)}
                className="bg-transparent font-bold text-slate-800 focus:outline-none cursor-pointer"
              >
                <option value="All">All Classes</option>
                {classes.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>

            <div className="flex items-center space-x-1.5 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-xl text-xs">
              <span className="text-slate-500 font-medium">Section:</span>
              <select
                value={selectedSection}
                onChange={(e) => setSelectedSection(e.target.value)}
                className="bg-transparent font-bold text-slate-800 focus:outline-none cursor-pointer"
              >
                <option value="All">All Sections</option>
                {sections.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>

            <div className="flex items-center space-x-1.5 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-xl text-xs">
              <span className="text-slate-500 font-medium">ID Status:</span>
              <select
                value={selectedStatus}
                onChange={(e) => setSelectedStatus(e.target.value)}
                className="bg-transparent font-bold text-slate-800 focus:outline-none cursor-pointer"
              >
                <option value="All">All Statuses</option>
                <option value="Pending">Pending</option>
                <option value="Accepted">Accepted</option>
                <option value="Rejected">Rejected</option>
                <option value="Generated">Generated</option>
              </select>
            </div>

            <div className="flex items-center space-x-1.5 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-xl text-xs">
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
                <span className="text-slate-500 font-medium">Batch:</span>
                <select
                  value={selectedBatchId}
                  onChange={(e) => setSelectedBatchId(e.target.value)}
                  className="bg-transparent font-bold text-slate-800 focus:outline-none cursor-pointer max-w-[160px]"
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

        {/* Import Source Quick Pills + Group Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-1.5">
            {IMPORT_SOURCE_FILTERS.map(opt => {
              const count = sourceCounts[opt.value] || 0;
              const active = selectedImportSource === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setSelectedImportSource(opt.value)}
                  className={`px-3 py-1 rounded-lg text-[11px] font-semibold transition flex items-center space-x-1.5 ${
                    active
                      ? 'bg-[#0F2957] text-white shadow-sm'
                      : 'bg-slate-50 text-slate-600 hover:bg-slate-100 border border-slate-200'
                  }`}
                >
                  <span>{opt.label}</span>
                  <span className={`px-1.5 py-0.2 rounded-full text-[10px] ${active ? 'bg-blue-600 text-white' : 'bg-white text-slate-500'}`}>
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 px-2.5 py-1 rounded-lg hover:bg-slate-100 flex items-center space-x-1 transition"
              >
                <X className="w-3.5 h-3.5" />
                <span>Clear Filters</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setShowArchived(!showArchived);
                setSelectedStudentIds([]);
              }}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold transition flex items-center space-x-1.5 border ${
                showArchived
                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Archive className="w-3.5 h-3.5" />
              <span>{showArchived ? 'Showing Archived' : 'Show Archived'}</span>
            </button>
            <button
              type="button"
              onClick={() => setGroupByBatch(!groupByBatch)}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold transition flex items-center space-x-1.5 border ${
                groupByBatch
                  ? 'bg-blue-50 text-[#1D4ED8] border-blue-200'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>{groupByBatch ? 'Grouped by Batch' : 'Group by Batch'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Students Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
              Students List ({filteredStudents.length} matching)
            </span>
            {selectedBatchId !== 'ALL' && selectedBatchId !== '__LEGACY__' && onInspectBatchRequests && (
              <button
                type="button"
                onClick={() => onInspectBatchRequests(selectedBatchId)}
                className="text-[11px] font-semibold text-[#1D4ED8] bg-blue-50 hover:bg-blue-100 border border-blue-200 px-2.5 py-1 rounded-lg flex items-center space-x-1 transition"
              >
                <CreditCard className="w-3.5 h-3.5" />
                <span>Inspect Batch Requests</span>
              </button>
            )}
          </div>
          {selectedStudentIds.length > 0 && (
            <button
              type="button"
              onClick={() => setSelectedStudentIds([])}
              className="text-xs font-semibold text-blue-600 bg-blue-50 hover:bg-blue-100 px-3 py-1 rounded-lg transition"
            >
              {selectedStudentIds.length} selected • Clear
            </button>
          )}
        </div>

        {/* Bulk Live Action Bar (Accept / Pending / Reject / Generate / Export) */}
        {selectedStudentIds.length > 0 && (() => {
          const selectedStudents = filteredStudents.filter(s => selectedIdSet.has(s.id));
          return (
            <div className="bg-blue-50/90 border-b border-blue-200 px-5 py-3 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="text-xs font-bold text-[#0F2957]">
                  {selectedStudents.length} Student{selectedStudents.length === 1 ? '' : 's'} Selected
                </span>
                <input
                  type="text"
                  value={bulkRemark}
                  onChange={(e) => setBulkRemark(e.target.value)}
                  placeholder="Optional remark / rejection reason for Teacher App..."
                  className="px-3 py-1.5 bg-white border border-blue-200 rounded-xl text-xs w-64 sm:w-72 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={updatingStatus}
                  onClick={() => handleStatusUpdate(selectedStudents, 'Accepted', bulkRemark)}
                  className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-xs transition"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Accept</span>
                </button>
                <button
                  type="button"
                  disabled={updatingStatus}
                  onClick={() => handleStatusUpdate(selectedStudents, 'Pending', bulkRemark)}
                  className="px-3 py-1.5 bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-xs transition"
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>Mark Pending</span>
                </button>
                <button
                  type="button"
                  disabled={updatingStatus}
                  onClick={() => handleStatusUpdate(selectedStudents, 'Rejected', bulkRemark)}
                  className="px-3 py-1.5 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-xs transition"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>Reject</span>
                </button>
                <button
                  type="button"
                  disabled={updatingStatus}
                  onClick={() => handleStatusUpdate(selectedStudents, 'Generated', bulkRemark)}
                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-xs transition"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Mark Generated</span>
                </button>
                <button
                  type="button"
                  disabled={updatingStatus}
                  onClick={() => setConfirmDeleteStudents(true)}
                  className="px-3 py-1.5 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-xs transition"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete Selected ({selectedStudents.length})</span>
                </button>
              </div>
            </div>
          );
        })()}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 text-[11px] font-bold text-slate-500 uppercase tracking-wider border-b border-slate-200">
                <th className="p-4 w-12 text-center">
                  <input
                    type="checkbox"
                    onChange={handleSelectAll}
                    checked={filteredStudents.length > 0 && selectedStudentIds.length === filteredStudents.length}
                    className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4 cursor-pointer"
                  />
                </th>
                <th className="p-4">Student Photo & Name</th>
                <th className="p-4">Admission No</th>
                <th className="p-4">Class & Sec</th>
                <th className="p-4">Roll No</th>
                <th className="p-4">Parent Mobile</th>
                <th className="p-4">Import Source</th>
                <th className="p-4">Added By</th>
                <th className="p-4">ID Status</th>
                <th className="p-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filteredStudents.length === 0 ? (
                <tr>
                  <td colSpan={10} className="p-8 text-center text-slate-400">
                    No students found matching your filters.
                  </td>
                </tr>
              ) : groupByBatch ? (
                groupedStudents.map(([batchKey, list]) => {
                  const isLegacy = batchKey === '__LEGACY__';
                  const sourceMeta = getImportSourceMeta(list[0]?.importSource);
                  const allBatchSelected = list.every(s => selectedStudentIds.includes(s.id));
                  const pendingInBatch = list.filter(s => s.idCardStatus === 'Pending').length;
                  return (
                    <React.Fragment key={batchKey}>
                      <tr className="bg-blue-50/60 border-y border-blue-100">
                        <td className="p-3 text-center">
                          <input
                            type="checkbox"
                            checked={allBatchSelected}
                            onChange={() => handleSelectBatch(list)}
                            className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4 cursor-pointer"
                            title="Select entire batch"
                          />
                        </td>
                        <td colSpan={9} className="px-4 py-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-bold text-[#0F2957] font-mono">
                                {isLegacy ? 'Single / Legacy Entries (No Batch ID)' : `Batch: ${batchKey}`}
                              </span>
                              <span className={`inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${sourceMeta.badgeClass}`}>
                                <span>{sourceMeta.label}</span>
                              </span>
                              <span className="text-[11px] font-semibold text-slate-600">
                                {list.length} {list.length === 1 ? 'student' : 'students'}
                              </span>
                              <span className="text-[11px] text-slate-500">
                                • {formatClassesSummary(list)}
                              </span>
                            </div>
                            {!isLegacy && onInspectBatchRequests && (
                              <button
                                type="button"
                                onClick={() => onInspectBatchRequests(batchKey)}
                                className="text-[11px] font-semibold text-[#1D4ED8] bg-white hover:bg-blue-50 border border-blue-200 px-2.5 py-1 rounded-lg flex items-center space-x-1 transition shadow-xs"
                              >
                                <CreditCard className="w-3.5 h-3.5" />
                                <span>Pending Requests ({pendingInBatch})</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                      {list.map(renderStudentRow)}
                    </React.Fragment>
                  );
                })
              ) : (
                filteredStudents.map(renderStudentRow)
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Student Details Modal */}
      {viewingStudent && (() => {
        const viewPhotoSrc = getStudentPhotoSrc(viewingStudent);
        const viewPhotoMeta = photoFilenameMap.get(viewingStudent.id);
        const displayViewPhotoFile = viewPhotoMeta?.fullName || viewingStudent.photoFileName || '';
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F2957]/60 p-3 sm:p-6">
            <div className="bg-white rounded-2xl shadow-2xl max-w-xl w-full max-h-[90vh] flex flex-col overflow-hidden border border-slate-200 animate-in">
              <div className="shrink-0 bg-gradient-to-r from-[#0F2957] to-[#1D4ED8] px-6 py-4 text-white flex items-center justify-between">
                <div className="min-w-0">
                  <h3 className="text-base font-bold truncate">Student Complete Record</h3>
                  <p className="text-[11px] text-blue-100 truncate">
                    {school.schoolName} • Updates sync live to Teacher App
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setViewingStudent(null)}
                  className="text-white/80 hover:text-white p-1 rounded-lg hover:bg-white/10 shrink-0"
                >
                  <XCircle className="w-5 h-5" />
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto smooth-scroll p-5 sm:p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center space-x-4 min-w-0">
                    {viewPhotoSrc && !brokenPhotoIds[viewingStudent.id] ? (
                      <img
                        src={viewPhotoSrc}
                        alt={viewingStudent.studentName}
                        onError={() => setBrokenPhotoIds(prev => ({ ...prev, [viewingStudent.id]: true }))}
                        className="w-20 h-20 rounded-2xl object-cover border border-slate-200 shadow-md shrink-0 bg-slate-100"
                      />
                    ) : (
                      <div className="w-20 h-20 rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400 shrink-0">
                        <User className="w-8 h-8" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <h4 className="text-lg font-bold text-slate-900 truncate">{viewingStudent.studentName}</h4>
                      <p className="text-xs text-blue-600 font-semibold">Admission No: {viewingStudent.admissionNumber}</p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <span className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                          viewingStudent.idCardStatus === 'Generated' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
                          viewingStudent.idCardStatus === 'Accepted' ? 'bg-blue-50 text-blue-700 border-blue-200' :
                          viewingStudent.idCardStatus === 'Rejected' ? 'bg-red-50 text-red-700 border-red-200' :
                          'bg-amber-50 text-amber-700 border-amber-200'
                        }`}>
                          Status: {viewingStudent.idCardStatus || 'Pending'}
                        </span>
                        <span className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold ${getImportSourceMeta(viewingStudent.importSource).badgeClass}`}>
                          Source: {getImportSourceMeta(viewingStudent.importSource).label}
                        </span>
                      </div>
                    </div>
                  </div>
                  {viewPhotoSrc && (
                    <button
                      type="button"
                      disabled={downloadingPhotoId === viewingStudent.id}
                      onClick={() => handleDownloadSinglePhoto(viewingStudent)}
                      className="px-3.5 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download Photo {displayViewPhotoFile ? `(${displayViewPhotoFile})` : ''}</span>
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-4 text-xs bg-slate-50 p-4 rounded-xl border border-slate-100">
                  <div>
                    <span className="text-slate-400 block text-[10px] uppercase font-semibold">Class & Section</span>
                    <span className="font-bold text-slate-800">{viewingStudent.class} - {viewingStudent.section}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px] uppercase font-semibold">Roll Number</span>
                    <span className="font-bold text-slate-800">{viewingStudent.rollNumber}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px] uppercase font-semibold">Date of Birth</span>
                    <span className="font-bold text-slate-800">{viewingStudent.dob || 'N/A'}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px] uppercase font-semibold">Gender</span>
                    <span className="font-bold text-slate-800">{viewingStudent.gender || 'N/A'}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px] uppercase font-semibold">Father&apos;s Name</span>
                    <span className="font-bold text-slate-800">{viewingStudent.fatherName || 'N/A'}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px] uppercase font-semibold">Mother&apos;s Name</span>
                    <span className="font-bold text-slate-800">{viewingStudent.motherName || 'N/A'}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px] uppercase font-semibold">Academic Session</span>
                    <span className="font-bold text-slate-800">{viewingStudent.academicSession || school.academicSession || 'N/A'}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px] uppercase font-semibold">Blood Group</span>
                    <span className="font-bold text-slate-800">{viewingStudent.bloodGroup || 'N/A'}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px] uppercase font-semibold">Parent Mobile</span>
                    <span className="font-bold text-slate-800">{viewingStudent.parentMobile}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px] uppercase font-semibold">Added By Teacher</span>
                    <span className="font-bold text-slate-800">{viewingStudent.addedByTeacher}</span>
                  </div>
                  {viewingStudent.importBatchId && (
                    <div>
                      <span className="text-slate-400 block text-[10px] uppercase font-semibold">Import Batch ID</span>
                      <span className="font-bold font-mono text-blue-700 break-all">{viewingStudent.importBatchId}</span>
                    </div>
                  )}
                  {displayViewPhotoFile && (
                    <div>
                      <span className="text-slate-400 block text-[10px] uppercase font-semibold">Photo File Name</span>
                      <span className="font-bold font-mono text-indigo-700 break-all">{displayViewPhotoFile}</span>
                    </div>
                  )}
                </div>

                {viewingStudent.address && (
                  <div>
                    <span className="text-slate-400 block text-[10px] uppercase font-semibold mb-1">Residential Address</span>
                    <p className="text-xs font-medium text-slate-800 bg-slate-50 p-3 rounded-xl border border-slate-100">
                      {viewingStudent.address}
                    </p>
                  </div>
                )}

                <div className="bg-blue-50/60 border border-blue-100 rounded-xl p-4 space-y-2.5">
                  <label className="block text-[11px] font-bold text-[#0F2957] uppercase tracking-wider">
                    Live ID Card Status & Admin Remark (Syncs to Teacher App)
                  </label>
                  <input
                    type="text"
                    value={viewRemark}
                    onChange={(e) => setViewRemark(e.target.value)}
                    placeholder="Enter remark or rejection reason..."
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <button
                      type="button"
                      disabled={updatingStatus}
                      onClick={() => handleStatusUpdate([viewingStudent], 'Accepted', viewRemark)}
                      className="py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-1 transition"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Accept</span>
                    </button>
                    <button
                      type="button"
                      disabled={updatingStatus}
                      onClick={() => handleStatusUpdate([viewingStudent], 'Pending', viewRemark)}
                      className="py-2 bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-1 transition"
                    >
                      <Clock className="w-3.5 h-3.5" />
                      <span>Pending</span>
                    </button>
                    <button
                      type="button"
                      disabled={updatingStatus}
                      onClick={() => handleStatusUpdate([viewingStudent], 'Rejected', viewRemark)}
                      className="py-2 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-1 transition"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Reject</span>
                    </button>
                    <button
                      type="button"
                      disabled={updatingStatus}
                      onClick={() => handleStatusUpdate([viewingStudent], 'Generated', viewRemark)}
                      className="py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-1 transition"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>Generate</span>
                    </button>
                  </div>
                </div>
              </div>

              <div className="shrink-0 bg-slate-50 px-6 py-3 border-t border-slate-200 flex flex-wrap justify-between items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const target = viewingStudent;
                    setViewingStudent(null);
                    handleOpenEdit(target);
                  }}
                  className="px-4 py-2 bg-white border border-slate-200 text-slate-700 rounded-xl text-xs font-semibold hover:bg-slate-100 transition flex items-center gap-1.5"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>Edit Details</span>
                </button>
                <div className="flex items-center gap-2">
                  {viewingStudent.importBatchId && onInspectBatchRequests && (
                    <button
                      type="button"
                      onClick={() => {
                        const batch = viewingStudent.importBatchId!;
                        setViewingStudent(null);
                        onInspectBatchRequests(batch);
                      }}
                      className="px-4 py-2 bg-blue-50 text-[#1D4ED8] border border-blue-200 rounded-xl text-xs font-medium hover:bg-blue-100 transition"
                    >
                      View Batch Requests
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setViewingStudent(null)}
                    className="px-4 py-2 bg-[#0F2957] text-white rounded-xl text-xs font-medium hover:bg-blue-900 transition"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Edit Student Modal */}
      {editingStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F2957]/60 p-3 sm:p-6">
          <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden border border-slate-200 animate-in">
            <div className="shrink-0 bg-gradient-to-r from-[#0F2957] to-[#1D4ED8] px-6 py-4 text-white flex items-center justify-between">
              <div className="min-w-0">
                <h3 className="text-base font-bold truncate">Edit Student Record</h3>
                <p className="text-[11px] text-blue-100 truncate">Changes sync immediately to the Teacher App.</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingStudent(null)}
                className="text-white/80 hover:text-white p-1 rounded-lg hover:bg-white/10 shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              id="edit-student-form"
              onSubmit={handleSaveEdit}
              className="flex-1 min-h-0 overflow-y-auto smooth-scroll p-5 sm:p-6 space-y-4 text-xs"
            >
              {/* Photo Upload / Preview Row */}
              <div className="flex flex-wrap items-center gap-4 bg-slate-50 border border-slate-200 rounded-xl p-3.5">
                {editPhotoPreview ? (
                  <img
                    src={editPhotoPreview}
                    alt={editForm.studentName || 'Student'}
                    className="w-16 h-16 rounded-xl object-cover border border-slate-200 shadow-sm shrink-0 bg-white"
                  />
                ) : (
                  <div className="w-16 h-16 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-slate-400 shrink-0">
                    <User className="w-7 h-7" />
                  </div>
                )}
                <div className="flex-1 min-w-[180px] space-y-1">
                  <p className="font-bold text-slate-800">Student Photo</p>
                  <p className="text-[11px] text-slate-500">
                    Upload a new photo or set Photo File Name (e.g. <span className="font-mono">1.jpg</span>) for Excel parity.
                  </p>
                </div>
                <label className="px-3.5 py-2 bg-white hover:bg-blue-50 text-[#1D4ED8] border border-blue-200 rounded-xl font-semibold cursor-pointer flex items-center gap-1.5 transition shrink-0">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{editPhotoFile ? 'Change Photo' : 'Upload Photo'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleSelectEditPhoto}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Student Name *</label>
                  <input
                    type="text"
                    required
                    value={editForm.studentName || ''}
                    onChange={(e) => setEditForm({ ...editForm, studentName: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Admission Number *</label>
                  <input
                    type="text"
                    required
                    value={editForm.admissionNumber || ''}
                    onChange={(e) => setEditForm({ ...editForm, admissionNumber: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Class *</label>
                  <input
                    type="text"
                    required
                    value={editForm.class || ''}
                    onChange={(e) => setEditForm({ ...editForm, class: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Section</label>
                  <input
                    type="text"
                    value={editForm.section || ''}
                    onChange={(e) => setEditForm({ ...editForm, section: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Roll Number</label>
                  <input
                    type="text"
                    value={editForm.rollNumber || ''}
                    onChange={(e) => setEditForm({ ...editForm, rollNumber: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Parent Mobile</label>
                  <input
                    type="text"
                    value={editForm.parentMobile || ''}
                    onChange={(e) => setEditForm({ ...editForm, parentMobile: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Date of Birth</label>
                  <input
                    type="text"
                    value={editForm.dob || ''}
                    onChange={(e) => setEditForm({ ...editForm, dob: e.target.value })}
                    placeholder="YYYY-MM-DD"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Academic Session</label>
                  <input
                    type="text"
                    value={editForm.academicSession || ''}
                    onChange={(e) => setEditForm({ ...editForm, academicSession: e.target.value })}
                    placeholder="2026-2027"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Gender</label>
                  <select
                    value={editForm.gender || ''}
                    onChange={(e) => setEditForm({ ...editForm, gender: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="">Select Gender</option>
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Father&apos;s Name</label>
                  <input
                    type="text"
                    value={editForm.fatherName || ''}
                    onChange={(e) => setEditForm({ ...editForm, fatherName: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Mother&apos;s Name</label>
                  <input
                    type="text"
                    value={editForm.motherName || ''}
                    onChange={(e) => setEditForm({ ...editForm, motherName: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Blood Group</label>
                  <input
                    type="text"
                    value={editForm.bloodGroup || ''}
                    onChange={(e) => setEditForm({ ...editForm, bloodGroup: e.target.value })}
                    placeholder="e.g. O+"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">ID Card Status</label>
                  <select
                    value={editForm.idCardStatus || 'Pending'}
                    onChange={(e) => setEditForm({ ...editForm, idCardStatus: e.target.value as Student['idCardStatus'] })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="Pending">Pending</option>
                    <option value="Accepted">Accepted</option>
                    <option value="Rejected">Rejected</option>
                    <option value="Generated">Generated</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Photo File Name</label>
                  <input
                    type="text"
                    value={editForm.photoFileName || ''}
                    onChange={(e) => setEditForm({ ...editForm, photoFileName: e.target.value })}
                    placeholder="e.g. 1.jpg"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Admin Remark</label>
                  <input
                    type="text"
                    value={editForm.adminRemark || ''}
                    onChange={(e) => setEditForm({ ...editForm, adminRemark: e.target.value })}
                    placeholder="Optional remark visible to Teacher App"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Residential Address</label>
                  <textarea
                    rows={2}
                    value={editForm.address || ''}
                    onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>
            </form>

            <div className="shrink-0 bg-slate-50 border-t border-slate-200 px-6 py-3.5 space-y-2.5">
              {editModalError && (
                <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-3.5 py-2 text-xs flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="min-w-0 break-words">{editModalError}</span>
                </div>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingStudent(null)}
                  className="px-4 py-2 bg-white border border-slate-200 text-slate-700 rounded-xl text-xs font-medium hover:bg-slate-100 transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  form="edit-student-form"
                  disabled={savingEdit}
                  className="px-5 py-2 bg-[#1D4ED8] text-white rounded-xl text-xs font-semibold hover:bg-blue-800 transition disabled:opacity-50"
                >
                  {savingEdit ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Per-School Student Form Field Control Modal (all 14 fields) */}
      {showFormConfigModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F2957]/60 p-3 sm:p-6">
          <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden border border-slate-200 animate-in">
            <div className="shrink-0 bg-gradient-to-r from-[#0F2957] to-[#1D4ED8] px-6 py-4 text-white flex items-center justify-between">
              <div className="min-w-0">
                <h3 className="text-base font-bold truncate">Student Form Field Control</h3>
                <p className="text-[11px] text-blue-100 truncate">
                  {school.schoolName} • Toggle & lock all 14 fields in schools/{school.id}.formConfig
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowFormConfigModal(false)}
                className="text-white/80 hover:text-white p-1 rounded-lg hover:bg-white/10 shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto smooth-scroll p-5 sm:p-6">
              <FormFieldControls formConfig={draftFormConfig} onChange={setDraftFormConfig} />
            </div>

            <div className="shrink-0 bg-slate-50 border-t border-slate-200 px-6 py-3.5 space-y-3">
              {formConfigError && (
                <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-3.5 py-2.5 text-xs flex items-start gap-2 break-words">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="min-w-0 break-all">{formConfigError}</span>
                </div>
              )}
              <div className="flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setShowFormConfigModal(false)}
                  className="px-4 py-2 bg-white border border-slate-200 text-slate-700 rounded-xl text-xs font-medium hover:bg-slate-100 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={savingFormConfig}
                  onClick={handleSaveFormConfig}
                  className="px-5 py-2 bg-[#1D4ED8] hover:bg-blue-700 disabled:bg-blue-400 text-white rounded-xl text-xs font-semibold shadow-md transition-colors"
                >
                  {savingFormConfig ? 'Saving...' : 'Save Form Config'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Delete Students Modal */}
      {confirmDeleteStudents && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F2957]/60 p-3 sm:p-6">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full overflow-hidden border border-slate-200 animate-in">
            <div className="bg-red-600 px-6 py-4 text-white flex items-center justify-between">
              <h3 className="text-base font-bold">Confirm Student Deletion</h3>
              <button
                type="button"
                onClick={() => setConfirmDeleteStudents(false)}
                className="text-white/80 hover:text-white p-1 rounded-lg hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4 text-xs">
              <div className="bg-red-50 border border-red-200 rounded-xl p-3.5 text-red-800 space-y-1">
                <p className="font-bold">Are you sure?</p>
                <p>
                  You are about to permanently delete <strong>{selectedStudentIds.length}</strong> student record{selectedStudentIds.length === 1 ? '' : 's'} and their linked ID card requests from {school.schoolName}.
                </p>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={deletingStudents}
                  onClick={() => setConfirmDeleteStudents(false)}
                  className="px-4 py-2 bg-slate-100 text-slate-700 rounded-xl font-medium hover:bg-slate-200 transition"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={deletingStudents}
                  onClick={handleBulkDeleteStudents}
                  className="px-4 py-2 bg-red-600 text-white rounded-xl font-semibold hover:bg-red-700 transition disabled:opacity-50"
                >
                  {deletingStudents ? 'Deleting...' : 'Yes, Delete Permanently'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Admin Add Student Modal (Single Add + Combo Excel + Photos) */}
      {addStudentMode && (
        <AddStudentModal
          school={school}
          actorEmail={actorEmail}
          initialMode={addStudentMode}
          onClose={() => setAddStudentMode(null)}
          onSuccess={(message) => {
            setAddStudentMode(null);
            setActionSuccess(message);
            window.setTimeout(() => setActionSuccess(''), 6000);
            onRefresh();
          }}
        />
      )}
    </div>
  );
};
