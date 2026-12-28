import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  UserPlus,
  Layers,
  Upload,
  Image as ImageIcon,
  FileSpreadsheet,
  Download,
  CheckCircle2,
  AlertTriangle,
  Trash2,
  User,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { collection, doc, setDoc, writeBatch } from 'firebase/firestore';
import { db, writeActivityLog } from '../firebase';
import { School, Student } from '../types';
import { resolveSchoolFormConfig } from '../utils/formConfigUtils';
import { formatClassesSummary, sanitizePhotoFileName } from '../utils/importUtils';
import {
  autoMatchPhotosToRows,
  ComboStudentRow,
  downloadSampleStudentExcel,
  parseStudentExcelFile,
  PhotoMatchReason,
  uploadStudentPhoto,
} from '../utils/studentUploadUtils';

interface AddStudentModalProps {
  school: School;
  actorEmail: string;
  initialMode: 'single' | 'combo';
  onClose: () => void;
  onSuccess: (message: string) => void;
}

const MATCH_BADGE: Record<PhotoMatchReason, { label: string; cls: string }> = {
  photoFileName: { label: 'Photo Name', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  admissionNumber: { label: 'Adm No', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  rollNumber: { label: 'Roll No', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  studentName: { label: 'Name', cls: 'bg-cyan-50 text-cyan-700 border-cyan-200' },
  manual: { label: 'Manual', cls: 'bg-purple-50 text-purple-700 border-purple-200' },
  none: { label: 'No Photo', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
};

export const AddStudentModal: React.FC<AddStudentModalProps> = ({
  school,
  actorEmail,
  initialMode,
  onClose,
  onSuccess,
}) => {
  const [mode, setMode] = useState<'single' | 'combo'>(initialMode);
  const { enabledFields } = useMemo(() => resolveSchoolFormConfig(school), [school]);
  const [showDisabledFields, setShowDisabledFields] = useState(false);

  // Single student state
  const [studentName, setStudentName] = useState('');
  const [admissionNumber, setAdmissionNumber] = useState('');
  const [studentClass, setStudentClass] = useState('');
  const [section, setSection] = useState('');
  const [rollNumber, setRollNumber] = useState('');
  const [academicSession, setAcademicSession] = useState(school.academicSession || '2026-2027');
  const [dob, setDob] = useState('');
  const [gender, setGender] = useState('');
  const [fatherName, setFatherName] = useState('');
  const [motherName, setMotherName] = useState('');
  const [parentMobile, setParentMobile] = useState('');
  const [bloodGroup, setBloodGroup] = useState('');
  const [address, setAddress] = useState('');
  const [singlePhotoFile, setSinglePhotoFile] = useState<File | null>(null);
  const [singlePhotoPreview, setSinglePhotoPreview] = useState('');
  const [initialStatus, setInitialStatus] = useState<'Pending' | 'Accepted' | 'Generated'>('Accepted');
  const [singleSaving, setSingleSaving] = useState(false);
  const [singleError, setSingleError] = useState('');

  // Combo import state (Excel + Photos)
  const [excelFileName, setExcelFileName] = useState('');
  const [parsedRows, setParsedRows] = useState<ComboStudentRow[]>([]);
  const [uploadedPhotos, setUploadedPhotos] = useState<File[]>([]);
  const [comboStatus, setComboStatus] = useState<'Pending' | 'Accepted' | 'Generated'>('Accepted');
  const [previewFilter, setPreviewFilter] = useState<'all' | 'matched' | 'unmatched'>('all');
  const [comboLoading, setComboLoading] = useState(false);
  const [comboSaving, setComboSaving] = useState(false);
  const [comboProgress, setComboProgress] = useState('');
  const [comboError, setComboError] = useState('');

  const previewUrlsRef = useRef<string[]>([]);

  const revokeUrls = (urls: string[]) => {
    for (const u of urls) {
      if (u && u.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(u);
        } catch {
          // ignore
        }
      }
    }
  };

  useEffect(() => {
    return () => {
      revokeUrls(previewUrlsRef.current);
      if (singlePhotoPreview.startsWith('blob:')) {
        URL.revokeObjectURL(singlePhotoPreview);
      }
    };
  }, [singlePhotoPreview]);

  const disabledCount = useMemo(
    () => Object.values(enabledFields).filter((v) => !v).length,
    [enabledFields]
  );

  const shouldRenderField = (key: keyof typeof enabledFields) =>
    enabledFields[key] || showDisabledFields;

  const handleSinglePhotoSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (singlePhotoPreview.startsWith('blob:')) {
      URL.revokeObjectURL(singlePhotoPreview);
    }
    setSinglePhotoFile(file);
    setSinglePhotoPreview(URL.createObjectURL(file));
  };

  const handleSaveSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    setSingleError('');

    const cleanName = studentName.trim();
    const cleanAdm = admissionNumber.trim();
    const cleanClass = studentClass.trim();

    if (!cleanName && !cleanAdm) {
      setSingleError('Please enter at least Student Name or Admission Number.');
      return;
    }

    setSingleSaving(true);
    try {
      const now = new Date().toISOString();
      const studentId = `stu_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const cardId = `card_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

      let photoUrl = '';
      let photoFileName = '';
      if (singlePhotoFile) {
        const preferredName = sanitizePhotoFileName(singlePhotoFile.name, cleanAdm || studentId, 'jpg');
        const uploaded = await uploadStudentPhoto(school.id, studentId, singlePhotoFile, preferredName);
        photoUrl = uploaded.photoUrl;
        photoFileName = uploaded.photoFileName;
      }

      const studentDoc: Student = {
        id: studentId,
        schoolId: school.id,
        studentName: cleanName || cleanAdm,
        admissionNumber: cleanAdm,
        class: cleanClass,
        section: section.trim(),
        rollNumber: rollNumber.trim(),
        academicSession: academicSession.trim() || school.academicSession || '2026-2027',
        dob: dob.trim(),
        gender: gender.trim(),
        fatherName: fatherName.trim(),
        motherName: motherName.trim(),
        parentMobile: parentMobile.trim(),
        bloodGroup: bloodGroup.trim(),
        address: address.trim(),
        photoUrl,
        photoFileName,
        addedByTeacher: `Admin (${actorEmail})`,
        idCardStatus: initialStatus,
        importSource: 'SINGLE',
        dateAdded: now,
        archived: false,
        updatedAt: now,
      };

      await setDoc(doc(db, 'students', studentId), studentDoc);
      await setDoc(doc(db, 'idCards', cardId), {
        id: cardId,
        schoolId: school.id,
        studentId,
        studentName: studentDoc.studentName,
        admissionNumber: studentDoc.admissionNumber,
        class: studentDoc.class,
        status: initialStatus,
        adminRemark: initialStatus === 'Pending' ? '' : `Added by Admin (${actorEmail})`,
        importSource: 'SINGLE',
        photoFileName,
        requestedAt: now,
        updatedAt: now,
      });

      await writeActivityLog({
        actor: actorEmail,
        action: 'STUDENT_ADDED_BY_ADMIN',
        schoolId: school.id,
        schoolName: school.schoolName,
        schoolCode: school.schoolCode,
        studentId,
        importSource: 'SINGLE',
        details: `Admin added student ${studentDoc.studentName} (${studentDoc.admissionNumber || 'No Adm'}) in ${school.schoolName}.`,
      });

      onSuccess(`Student "${studentDoc.studentName}" added to ${school.schoolName}.`);
    } catch (err: any) {
      setSingleError(err?.message || 'Failed to add student. Check Firestore permissions.');
    } finally {
      setSingleSaving(false);
    }
  };

  // Combo import handlers
  const handleExcelUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setComboError('');
    setComboLoading(true);
    try {
      const rows = await parseStudentExcelFile(file, school.academicSession || '2026-2027');
      revokeUrls(previewUrlsRef.current);
      const matched = autoMatchPhotosToRows(rows, uploadedPhotos);
      previewUrlsRef.current = matched.map((r) => r.previewUrl).filter((u): u is string => Boolean(u));
      setExcelFileName(file.name);
      setParsedRows(matched);
    } catch (err: any) {
      setComboError(err?.message || 'Could not parse the Excel/CSV file.');
    } finally {
      setComboLoading(false);
      e.target.value = '';
    }
  };

  const handlePhotosUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).filter((f) => f.type.startsWith('image/') || /\.(jpg|jpeg|png|webp)$/i.test(f.name));
    if (files.length === 0) return;
    setComboError('');

    // Merge with existing uploaded photos (deduplicated by filename, newer replaces older)
    const fileMap = new Map<string, File>();
    for (const prev of uploadedPhotos) fileMap.set(prev.name, prev);
    for (const f of files) fileMap.set(f.name, f);
    const nextFiles = Array.from(fileMap.values());
    setUploadedPhotos(nextFiles);

    if (parsedRows.length > 0) {
      revokeUrls(previewUrlsRef.current);
      const matched = autoMatchPhotosToRows(parsedRows, nextFiles);
      previewUrlsRef.current = matched.map((r) => r.previewUrl).filter((u): u is string => Boolean(u));
      setParsedRows(matched);
    }
    e.target.value = '';
  };

  const handleAssignRowPhoto = (localId: string, file: File | null) => {
    setParsedRows((prev) =>
      prev.map((row) => {
        if (row.localId !== localId) return row;
        if (row.previewUrl?.startsWith('blob:')) {
          URL.revokeObjectURL(row.previewUrl);
        }
        if (!file) {
          return { ...row, matchedFile: undefined, previewUrl: undefined, matchReason: 'none' };
        }
        const nextUrl = URL.createObjectURL(file);
        previewUrlsRef.current.push(nextUrl);
        return {
          ...row,
          matchedFile: file,
          previewUrl: nextUrl,
          matchReason: 'manual',
          photoFileName: file.name,
        };
      })
    );
  };

  const handleRemoveComboRow = (localId: string) => {
    setParsedRows((prev) => {
      const target = prev.find((r) => r.localId === localId);
      if (target?.previewUrl?.startsWith('blob:')) {
        URL.revokeObjectURL(target.previewUrl);
      }
      return prev.filter((r) => r.localId !== localId);
    });
  };

  const comboStats = useMemo(() => {
    const matched = parsedRows.filter((r) => Boolean(r.matchedFile)).length;
    return {
      total: parsedRows.length,
      matched,
      unmatched: parsedRows.length - matched,
    };
  }, [parsedRows]);

  const filteredPreviewRows = useMemo(() => {
    if (previewFilter === 'matched') return parsedRows.filter((r) => Boolean(r.matchedFile));
    if (previewFilter === 'unmatched') return parsedRows.filter((r) => !r.matchedFile);
    return parsedRows;
  }, [parsedRows, previewFilter]);

  const handleSaveCombo = async () => {
    setComboError('');
    if (parsedRows.length === 0) {
      setComboError('Please upload an Excel/CSV student sheet first.');
      return;
    }

    setComboSaving(true);
    setComboProgress('Preparing combo import...');
    try {
      const batchId = `batch_${Date.now()}`;
      const now = new Date().toISOString();
      const baseTs = Date.now();

      const preparedStudents: Array<{ student: Student; cardId: string }> = [];

      for (let i = 0; i < parsedRows.length; i++) {
        const row = parsedRows[i];
        setComboProgress(
          row.matchedFile
            ? `Processing photo ${i + 1} of ${parsedRows.length} (${row.studentName || row.admissionNumber})...`
            : `Preparing student ${i + 1} of ${parsedRows.length}...`
        );

        const studentId = `stu_${baseTs}_${i}_${Math.random().toString(36).slice(2, 5)}`;
        const cardId = `card_${baseTs}_${i}_${Math.random().toString(36).slice(2, 5)}`;

        let photoUrl = '';
        let photoFileName = row.photoFileName
          ? sanitizePhotoFileName(row.photoFileName, row.admissionNumber || studentId, 'jpg')
          : '';

        if (row.matchedFile) {
          const uploaded = await uploadStudentPhoto(
            school.id,
            studentId,
            row.matchedFile,
            row.photoFileName || row.matchedFile.name
          );
          photoUrl = uploaded.photoUrl;
          photoFileName = uploaded.photoFileName;
        }

        const studentDoc: Student = {
          id: studentId,
          schoolId: school.id,
          studentName: row.studentName || row.admissionNumber || `Student ${i + 1}`,
          admissionNumber: row.admissionNumber,
          class: row.class,
          section: row.section,
          rollNumber: row.rollNumber,
          academicSession: row.academicSession || school.academicSession || '2026-2027',
          dob: row.dob,
          gender: row.gender,
          fatherName: row.fatherName,
          motherName: row.motherName,
          parentMobile: row.parentMobile,
          bloodGroup: row.bloodGroup,
          address: row.address,
          photoUrl,
          photoFileName,
          addedByTeacher: `Admin (${actorEmail})`,
          idCardStatus: comboStatus,
          importSource: 'COMBO',
          importBatchId: batchId,
          dateAdded: now,
          archived: false,
          updatedAt: now,
        };

        preparedStudents.push({ student: studentDoc, cardId });
      }

      setComboProgress(`Saving ${preparedStudents.length} students to Firestore...`);

      // Write in batches of 150 pairs (300 writes < 500 Firestore batch limit)
      const PAIR_CHUNK = 150;
      for (let i = 0; i < preparedStudents.length; i += PAIR_CHUNK) {
        const chunk = preparedStudents.slice(i, i + PAIR_CHUNK);
        const batch = writeBatch(db);
        for (const { student, cardId } of chunk) {
          batch.set(doc(collection(db, 'students'), student.id), student);
          batch.set(doc(collection(db, 'idCards'), cardId), {
            id: cardId,
            schoolId: school.id,
            studentId: student.id,
            studentName: student.studentName,
            admissionNumber: student.admissionNumber,
            class: student.class,
            status: comboStatus,
            adminRemark: comboStatus === 'Pending' ? '' : `Combo imported by Admin (${actorEmail})`,
            importSource: 'COMBO',
            importBatchId: batchId,
            photoFileName: student.photoFileName || '',
            requestedAt: now,
            updatedAt: now,
          });
        }
        await batch.commit();
      }

      const classesSummary = formatClassesSummary(preparedStudents.map((p) => p.student));
      const notifId = `notif_${Date.now()}`;
      await setDoc(doc(db, 'notifications', notifId), {
        id: notifId,
        schoolId: school.id,
        schoolName: school.schoolName,
        schoolCode: school.schoolCode,
        title: `Combo Import: ${preparedStudents.length} Students Added`,
        message: `Admin imported ${preparedStudents.length} students (${comboStats.matched} with matched photos) for ${school.schoolName}. Batch: ${batchId}`,
        type: 'BULK_STUDENTS_IMPORTED',
        action: 'BULK_STUDENTS_IMPORTED',
        importSource: 'COMBO',
        importBatchId: batchId,
        studentCount: preparedStudents.length,
        classesSummary,
        read: false,
        createdAt: now,
      });

      await writeActivityLog({
        actor: actorEmail,
        action: 'BULK_STUDENTS_IMPORTED',
        schoolId: school.id,
        schoolName: school.schoolName,
        schoolCode: school.schoolCode,
        importSource: 'COMBO',
        importBatchId: batchId,
        studentCount: preparedStudents.length,
        classesSummary,
        details: `Admin Combo Imported ${preparedStudents.length} students (${comboStats.matched} photos matched) in ${school.schoolName}. Batch ID: ${batchId}`,
      });

      onSuccess(
        `Combo imported ${preparedStudents.length} students (${comboStats.matched} with photos) into ${school.schoolName}.`
      );
    } catch (err: any) {
      setComboError(err?.message || 'Failed to save combo import batch. Check Firestore permissions.');
    } finally {
      setComboSaving(false);
      setComboProgress('');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F2957]/60 p-3 sm:p-6">
      <div className="bg-white rounded-2xl shadow-2xl max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden border border-slate-200 animate-in">
        {/* Sticky Header */}
        <div className="shrink-0 bg-gradient-to-r from-[#0F2957] to-[#1D4ED8] px-6 py-4 text-white flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-base font-bold truncate">Add Students — {school.schoolName}</h3>
            <p className="text-[11px] text-blue-100 truncate">
              Single student entry or Combo import using Excel sheet + matching student photos
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-white/80 hover:text-white p-1 rounded-lg hover:bg-white/10 transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Switcher Tabs */}
        <div className="shrink-0 bg-slate-50 border-b border-slate-200 px-6 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex bg-slate-200/70 p-1 rounded-xl gap-1">
            <button
              type="button"
              onClick={() => setMode('single')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                mode === 'single'
                  ? 'bg-white text-[#0F2957] shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Single Student (1 Add)</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('combo')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                mode === 'combo'
                  ? 'bg-white text-[#0F2957] shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Combo (Excel + Photos)</span>
            </button>
          </div>

          {mode === 'single' && disabledCount > 0 && (
            <button
              type="button"
              onClick={() => setShowDisabledFields((v) => !v)}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1D4ED8] hover:underline"
            >
              {showDisabledFields ? (
                <>
                  <ChevronUp className="w-3.5 h-3.5" />
                  Hide {disabledCount} disabled form field{disabledCount === 1 ? '' : 's'}
                </>
              ) : (
                <>
                  <ChevronDown className="w-3.5 h-3.5" />
                  Show {disabledCount} disabled field{disabledCount === 1 ? '' : 's'} too
                </>
              )}
            </button>
          )}
        </div>

        {/* Body */}
        {mode === 'single' ? (
          <form
            id="admin-single-student-form"
            onSubmit={handleSaveSingle}
            noValidate
            className="flex-1 overflow-y-auto smooth-scroll p-5 sm:p-6 space-y-5 text-xs"
          >
            {/* Photo Picker + Initial Status */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-slate-50 border border-slate-200 rounded-xl p-4">
              <div className="flex items-center gap-4 min-w-0">
                {singlePhotoPreview ? (
                  <img
                    src={singlePhotoPreview}
                    alt="Preview"
                    className="w-16 h-16 rounded-xl object-cover border border-slate-200 shadow-sm shrink-0"
                  />
                ) : (
                  <div className="w-16 h-16 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-slate-400 shrink-0">
                    <User className="w-7 h-7" />
                  </div>
                )}
                <div className="min-w-0 space-y-1.5">
                  <p className="text-xs font-bold text-slate-800">
                    Student Photo {enabledFields.photo ? '' : '(Disabled in Form Config)'}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-blue-50 text-[#1D4ED8] border border-blue-200 rounded-lg font-semibold cursor-pointer transition-colors">
                      <Upload className="w-3.5 h-3.5" />
                      <span>{singlePhotoFile ? 'Change Photo' : 'Upload Photo'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleSinglePhotoSelect}
                        className="hidden"
                      />
                    </label>
                    {singlePhotoFile && (
                      <button
                        type="button"
                        onClick={() => {
                          if (singlePhotoPreview.startsWith('blob:')) URL.revokeObjectURL(singlePhotoPreview);
                          setSinglePhotoFile(null);
                          setSinglePhotoPreview('');
                        }}
                        className="text-red-600 hover:underline font-medium"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  {singlePhotoFile && (
                    <p className="text-[11px] font-mono text-slate-500 truncate">{singlePhotoFile.name}</p>
                  )}
                </div>
              </div>

              <div className="sm:w-48 shrink-0">
                <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wider mb-1">
                  Initial Card Status
                </label>
                <select
                  value={initialStatus}
                  onChange={(e) => setInitialStatus(e.target.value as 'Pending' | 'Accepted' | 'Generated')}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                >
                  <option value="Accepted">Accepted (Approved)</option>
                  <option value="Pending">Pending Review</option>
                  <option value="Generated">Generated</option>
                </select>
              </div>
            </div>

            {/* Dynamic 14 Fields */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {shouldRenderField('fullName') && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Full Name {enabledFields.fullName ? '' : '(Disabled)'}
                  </label>
                  <input
                    type="text"
                    value={studentName}
                    onChange={(e) => setStudentName(e.target.value)}
                    placeholder="e.g. Aarav Sharma"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                </div>
              )}

              {shouldRenderField('admissionNumber') && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Admission Number {enabledFields.admissionNumber ? '' : '(Disabled)'}
                  </label>
                  <input
                    type="text"
                    value={admissionNumber}
                    onChange={(e) => setAdmissionNumber(e.target.value)}
                    placeholder="e.g. 1001"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                </div>
              )}

              {shouldRenderField('className') && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Class {enabledFields.className ? '' : '(Disabled)'}
                  </label>
                  <input
                    type="text"
                    value={studentClass}
                    onChange={(e) => setStudentClass(e.target.value)}
                    placeholder="e.g. 5 or Nursery"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                </div>
              )}

              {shouldRenderField('section') && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Section {enabledFields.section ? '' : '(Disabled)'}
                  </label>
                  <input
                    type="text"
                    value={section}
                    onChange={(e) => setSection(e.target.value)}
                    placeholder="e.g. A"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                </div>
              )}

              {shouldRenderField('rollNumber') && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Roll Number {enabledFields.rollNumber ? '' : '(Disabled)'}
                  </label>
                  <input
                    type="text"
                    value={rollNumber}
                    onChange={(e) => setRollNumber(e.target.value)}
                    placeholder="e.g. 12"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                </div>
              )}

              {shouldRenderField('academicSession') && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Academic Session {enabledFields.academicSession ? '' : '(Disabled)'}
                  </label>
                  <input
                    type="text"
                    value={academicSession}
                    onChange={(e) => setAcademicSession(e.target.value)}
                    placeholder="2026-2027"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                </div>
              )}

              {shouldRenderField('dateOfBirth') && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Date of Birth {enabledFields.dateOfBirth ? '' : '(Disabled)'}
                  </label>
                  <input
                    type="date"
                    value={dob}
                    onChange={(e) => setDob(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                </div>
              )}

              {shouldRenderField('gender') && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Gender {enabledFields.gender ? '' : '(Disabled)'}
                  </label>
                  <select
                    value={gender}
                    onChange={(e) => setGender(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  >
                    <option value="">Select Gender</option>
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
              )}

              {shouldRenderField('fatherName') && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Father&apos;s Name {enabledFields.fatherName ? '' : '(Disabled)'}
                  </label>
                  <input
                    type="text"
                    value={fatherName}
                    onChange={(e) => setFatherName(e.target.value)}
                    placeholder="Father / guardian name"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                </div>
              )}

              {shouldRenderField('motherName') && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Mother&apos;s Name {enabledFields.motherName ? '' : '(Disabled)'}
                  </label>
                  <input
                    type="text"
                    value={motherName}
                    onChange={(e) => setMotherName(e.target.value)}
                    placeholder="Mother name"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                </div>
              )}

              {shouldRenderField('parentMobile') && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Parent Mobile {enabledFields.parentMobile ? '' : '(Disabled)'}
                  </label>
                  <input
                    type="tel"
                    value={parentMobile}
                    onChange={(e) => setParentMobile(e.target.value)}
                    placeholder="10-digit mobile number"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                </div>
              )}

              {shouldRenderField('bloodGroup') && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Blood Group {enabledFields.bloodGroup ? '' : '(Disabled)'}
                  </label>
                  <input
                    type="text"
                    value={bloodGroup}
                    onChange={(e) => setBloodGroup(e.target.value)}
                    placeholder="e.g. O+"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                </div>
              )}

              {shouldRenderField('address') && (
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Address {enabledFields.address ? '' : '(Disabled)'}
                  </label>
                  <textarea
                    rows={2}
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Residential address"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                </div>
              )}
            </div>
          </form>
        ) : (
          <div className="flex-1 overflow-y-auto smooth-scroll p-5 sm:p-6 space-y-5 text-xs">
            {/* Step 1 & Step 2 Upload Cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                      1. Upload Excel / CSV Sheet
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Supports .xlsx, .xls, .csv with any standard columns.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => downloadSampleStudentExcel(school)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white hover:bg-slate-100 border border-slate-200 text-[#0F2957] rounded-lg text-[11px] font-semibold shrink-0 transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Sample Excel
                  </button>
                </div>

                <label className="flex flex-col items-center justify-center gap-1.5 border-2 border-dashed border-slate-300 hover:border-[#1D4ED8] bg-white rounded-xl p-4 cursor-pointer transition-colors text-center">
                  <Upload className="w-5 h-5 text-[#1D4ED8]" />
                  <span className="font-semibold text-slate-800">
                    {comboLoading
                      ? 'Reading workbook...'
                      : excelFileName
                        ? `${excelFileName} (${parsedRows.length} rows)`
                        : 'Click to select Excel / CSV file'}
                  </span>
                  <span className="text-[10px] text-slate-400">
                    Include "Photo File Name" column or match by Admission No / Roll No / Name
                  </span>
                  <input
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={handleExcelUpload}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <ImageIcon className="w-4 h-4 text-purple-600" />
                      2. Upload Student Photos (Multi-Select)
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Auto-matches filenames like <span className="font-mono">1001.jpg</span> or{' '}
                      <span className="font-mono">Photo File Name</span>.
                    </p>
                  </div>
                  {uploadedPhotos.length > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-purple-100 text-purple-800 font-semibold text-[11px] shrink-0">
                      {uploadedPhotos.length} selected
                    </span>
                  )}
                </div>

                <label className="flex flex-col items-center justify-center gap-1.5 border-2 border-dashed border-slate-300 hover:border-purple-600 bg-white rounded-xl p-4 cursor-pointer transition-colors text-center">
                  <ImageIcon className="w-5 h-5 text-purple-600" />
                  <span className="font-semibold text-slate-800">
                    {uploadedPhotos.length > 0
                      ? `${uploadedPhotos.length} photos loaded — Click to add more`
                      : 'Click to select multiple student photos'}
                  </span>
                  <span className="text-[10px] text-slate-400">
                    JPG, PNG, WEBP supported (compressed automatically for fast upload)
                  </span>
                  <input
                    type="file"
                    multiple
                    accept="image/*"
                    onChange={handlePhotosUpload}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            {/* Preview Header & Stats */}
            {parsedRows.length > 0 && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3 bg-blue-50/70 border border-blue-200 rounded-xl px-4 py-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPreviewFilter('all')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                        previewFilter === 'all'
                          ? 'bg-[#0F2957] text-white'
                          : 'bg-white text-slate-700 border border-slate-200'
                      }`}
                    >
                      All ({comboStats.total})
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewFilter('matched')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                        previewFilter === 'matched'
                          ? 'bg-emerald-600 text-white'
                          : 'bg-white text-emerald-700 border border-emerald-200'
                      }`}
                    >
                      Matched Photos ({comboStats.matched})
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewFilter('unmatched')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                        previewFilter === 'unmatched'
                          ? 'bg-amber-600 text-white'
                          : 'bg-white text-amber-800 border border-amber-200'
                      }`}
                    >
                      No Photo ({comboStats.unmatched})
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-semibold text-slate-600">Batch Status:</span>
                    <select
                      value={comboStatus}
                      onChange={(e) =>
                        setComboStatus(e.target.value as 'Pending' | 'Accepted' | 'Generated')
                      }
                      className="px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-[11px] font-semibold text-slate-800 focus:outline-none"
                    >
                      <option value="Accepted">Accepted</option>
                      <option value="Pending">Pending</option>
                      <option value="Generated">Generated</option>
                    </select>
                  </div>
                </div>

                {/* Preview Table */}
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <div className="overflow-x-auto max-h-[320px] smooth-scroll">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="sticky top-0 z-10 bg-slate-100 text-[10px] font-bold uppercase tracking-wider text-slate-600 border-b border-slate-200">
                        <tr>
                          <th className="p-2.5">Photo</th>
                          <th className="p-2.5">Student Name</th>
                          <th className="p-2.5">Adm No</th>
                          <th className="p-2.5">Class / Sec</th>
                          <th className="p-2.5">Match</th>
                          <th className="p-2.5">Assign / Change Photo</th>
                          <th className="p-2.5 text-right">Remove</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 bg-white">
                        {filteredPreviewRows.map((row) => {
                          const badge = MATCH_BADGE[row.matchReason];
                          return (
                            <tr key={row.localId} className="hover:bg-slate-50/80">
                              <td className="p-2.5">
                                {row.previewUrl ? (
                                  <img
                                    src={row.previewUrl}
                                    alt={row.studentName}
                                    className="w-9 h-9 rounded-lg object-cover border border-slate-200"
                                  />
                                ) : (
                                  <div className="w-9 h-9 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400">
                                    <User className="w-4 h-4" />
                                  </div>
                                )}
                              </td>
                              <td className="p-2.5">
                                <p className="font-semibold text-slate-900 truncate max-w-[160px]">
                                  {row.studentName || '—'}
                                </p>
                                {row.fatherName && (
                                  <p className="text-[10px] text-slate-500 truncate max-w-[160px]">
                                    S/D/o {row.fatherName}
                                  </p>
                                )}
                              </td>
                              <td className="p-2.5 font-mono text-slate-700">
                                {row.admissionNumber || '—'}
                              </td>
                              <td className="p-2.5 text-slate-700 whitespace-nowrap">
                                {row.class || '—'}
                                {row.section ? ` - ${row.section}` : ''}
                                {row.rollNumber ? ` (#${row.rollNumber})` : ''}
                              </td>
                              <td className="p-2.5">
                                <span
                                  className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border whitespace-nowrap ${badge.cls}`}
                                >
                                  {badge.label}
                                </span>
                              </td>
                              <td className="p-2.5">
                                <div className="flex items-center gap-1.5">
                                  {uploadedPhotos.length > 0 && (
                                    <select
                                      value={row.matchedFile?.name || ''}
                                      onChange={(e) => {
                                        const picked = uploadedPhotos.find((f) => f.name === e.target.value) || null;
                                        handleAssignRowPhoto(row.localId, picked);
                                      }}
                                      className="max-w-[130px] px-2 py-1 bg-slate-50 border border-slate-200 rounded-lg text-[10px] font-mono text-slate-700"
                                    >
                                      <option value="">-- None --</option>
                                      {uploadedPhotos.map((f) => (
                                        <option key={f.name} value={f.name}>
                                          {f.name}
                                        </option>
                                      ))}
                                    </select>
                                  )}
                                  <label className="px-2 py-1 bg-blue-50 hover:bg-blue-100 text-[#1D4ED8] rounded-lg text-[10px] font-semibold cursor-pointer whitespace-nowrap">
                                    Pick
                                    <input
                                      type="file"
                                      accept="image/*"
                                      onChange={(e) => {
                                        const f = e.target.files?.[0];
                                        if (f) handleAssignRowPhoto(row.localId, f);
                                      }}
                                      className="hidden"
                                    />
                                  </label>
                                </div>
                              </td>
                              <td className="p-2.5 text-right">
                                <button
                                  type="button"
                                  onClick={() => handleRemoveComboRow(row.localId)}
                                  className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg hover:bg-red-50 transition-colors"
                                  title="Remove row from import"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Sticky Footer */}
        <div className="shrink-0 bg-slate-50 border-t border-slate-200 px-6 py-3.5 space-y-2.5">
          {(mode === 'single' ? singleError : comboError) && (
            <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-3.5 py-2.5 text-xs flex items-start gap-2 break-words">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="min-w-0 break-words">
                {mode === 'single' ? singleError : comboError}
              </span>
            </div>
          )}

          {comboSaving && comboProgress && (
            <div className="bg-blue-50 border border-blue-200 text-[#0F2957] rounded-xl px-3.5 py-2 text-xs font-medium flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#1D4ED8] animate-pulse shrink-0" />
              <span>{comboProgress}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-3">
            <button
              type="button"
              disabled={singleSaving || comboSaving}
              onClick={onClose}
              className="px-4 py-2 bg-white border border-slate-200 text-slate-700 rounded-xl text-xs font-medium hover:bg-slate-100 transition-colors"
            >
              Cancel
            </button>
            {mode === 'single' ? (
              <button
                type="submit"
                form="admin-single-student-form"
                disabled={singleSaving}
                className="px-5 py-2 bg-[#1D4ED8] hover:bg-blue-700 disabled:bg-blue-400 text-white rounded-xl text-xs font-semibold shadow-md transition-colors inline-flex items-center gap-1.5"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>{singleSaving ? 'Saving Student...' : 'Add Student'}</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={comboSaving || parsedRows.length === 0}
                onClick={handleSaveCombo}
                className="px-5 py-2 bg-[#1D4ED8] hover:bg-blue-700 disabled:bg-blue-400 text-white rounded-xl text-xs font-semibold shadow-md transition-colors inline-flex items-center gap-1.5"
              >
                <Layers className="w-3.5 h-3.5" />
                <span>
                  {comboSaving
                    ? 'Importing Batch...'
                    : `Import ${parsedRows.length} Student${parsedRows.length === 1 ? '' : 's'} (Combo)`}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
