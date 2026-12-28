import { ActivityLog, AppNotification, IdCardRequest, ImportSource, School, Student } from '../types';

export const IMPORT_SOURCE_FILTERS: Array<{ value: 'ALL' | ImportSource; label: string }> = [
  { value: 'ALL', label: 'All' },
  { value: 'SINGLE', label: 'Single' },
  { value: 'EXCEL', label: 'Excel/CSV' },
  { value: 'PHOTO_COMBO', label: 'Photo Batch' },
  { value: 'COMBO', label: 'Combo' },
];

export function normalizeImportSource(raw?: string | null): ImportSource {
  if (!raw) return 'SINGLE';
  const upper = String(raw).trim().toUpperCase();
  if (upper === 'EXCEL' || upper === 'CSV' || upper === 'EXCEL/CSV' || upper === 'EXCEL_IMPORT') {
    return 'EXCEL';
  }
  if (upper === 'PHOTO_COMBO' || upper === 'PHOTO_BATCH' || upper === 'PHOTO') {
    return 'PHOTO_COMBO';
  }
  if (upper === 'COMBO' || upper === 'EXCEL_PHOTO_COMBO' || upper === 'BULK_COMBO') {
    return 'COMBO';
  }
  return 'SINGLE';
}

export function getImportSourceMeta(raw?: string | null): {
  source: ImportSource;
  label: string;
  shortLabel: string;
  badgeClass: string;
  dotClass: string;
} {
  const source = normalizeImportSource(raw);
  switch (source) {
    case 'EXCEL':
      return {
        source,
        label: 'Excel/CSV',
        shortLabel: 'Excel',
        badgeClass: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
        dotClass: 'bg-emerald-500',
      };
    case 'PHOTO_COMBO':
      return {
        source,
        label: 'Photo Batch',
        shortLabel: 'Photo',
        badgeClass: 'bg-purple-50 text-purple-700 border border-purple-200',
        dotClass: 'bg-purple-500',
      };
    case 'COMBO':
      return {
        source,
        label: 'Combo',
        shortLabel: 'Combo',
        badgeClass: 'bg-blue-50 text-blue-700 border border-blue-200',
        dotClass: 'bg-blue-600',
      };
    case 'SINGLE':
    default:
      return {
        source: 'SINGLE',
        label: 'Single',
        shortLabel: 'Single',
        badgeClass: 'bg-slate-100 text-slate-600 border border-slate-200',
        dotClass: 'bg-slate-400',
      };
  }
}

export function sanitizePhotoFileName(rawName: string | undefined | null, fallbackBase: string, defaultExt = 'jpg'): string {
  const trimmed = (rawName || '').trim();
  const safeBase = (fallbackBase || 'student').replace(/[^a-zA-Z0-9._-]/g, '_') || 'student';

  if (!trimmed) {
    return `${safeBase}.${defaultExt}`;
  }

  // Strip directory segments and unsafe characters to prevent zip path issues
  const baseName = trimmed.replace(/^.*[\\/]/, '').replace(/[<>:"|?*\x00-\x1f\s]/g, '_');
  if (!baseName || baseName === '.' || baseName === '..') {
    return `${safeBase}.${defaultExt}`;
  }

  const hasExt = /\.[a-zA-Z0-9]{2,5}$/.test(baseName);
  return hasExt ? baseName : `${baseName}.${defaultExt}`;
}

export function isBulkImportLog(log: ActivityLog): boolean {
  const action = (log.action || '').toUpperCase();
  return action === 'BULK_STUDENTS_IMPORTED' || action.includes('BULK_STUDENTS_IMPORTED');
}

export function isBulkImportNotification(notif: AppNotification): boolean {
  const type = (notif.type || '').toUpperCase();
  const action = (notif.action || '').toUpperCase();
  const title = (notif.title || '').toUpperCase();
  return (
    type === 'BULK_STUDENTS_IMPORTED' ||
    action === 'BULK_STUDENTS_IMPORTED' ||
    title.includes('BULK_STUDENTS_IMPORTED') ||
    title.includes('BULK IMPORT')
  );
}

export interface BatchEntryMeta {
  isBulk: boolean;
  importBatchId?: string;
  importSource?: ImportSource;
  studentCount?: number;
  classesSummary?: string;
  pendingRequestCount: number;
  totalRequestCount: number;
}

export function extractBatchMeta(
  entry: ActivityLog | AppNotification,
  students: Student[],
  requests: IdCardRequest[]
): BatchEntryMeta {
  const metaObj = entry.metadata || {};
  const text = 'details' in entry ? entry.details || '' : entry.message || '';

  const isBulk =
    'action' in entry && entry.action
      ? isBulkImportLog(entry as ActivityLog) || isBulkImportNotification(entry as AppNotification)
      : isBulkImportNotification(entry as AppNotification);

  // Extract importBatchId from structured fields, metadata, or text fallback
  let importBatchId: string | undefined =
    entry.importBatchId ||
    metaObj.importBatchId ||
    metaObj.batchId ||
    undefined;

  if (!importBatchId && text) {
    const batchMatch = text.match(/batch(?:\s*id)?\s*[:=#]\s*([A-Za-z0-9._-]+)/i);
    if (batchMatch?.[1]) {
      importBatchId = batchMatch[1];
    }
  }

  const rawSource: string | undefined =
    entry.importSource || metaObj.importSource || undefined;

  // Match live students & requests by batchId
  const batchStudents = importBatchId
    ? students.filter((s) => s.importBatchId === importBatchId)
    : [];
  const batchRequests = importBatchId
    ? requests.filter((r) => {
        if (r.importBatchId === importBatchId) return true;
        const linked = students.find((s) => s.id === r.studentId);
        return linked?.importBatchId === importBatchId;
      })
    : [];

  // Determine studentCount
  let studentCount: number | undefined =
    typeof entry.studentCount === 'number'
      ? entry.studentCount
      : typeof entry.batchCount === 'number'
        ? entry.batchCount
        : typeof metaObj.studentCount === 'number'
          ? metaObj.studentCount
          : typeof metaObj.batchCount === 'number'
            ? metaObj.batchCount
            : typeof metaObj.count === 'number'
              ? metaObj.count
              : undefined;

  if (studentCount === undefined && batchStudents.length > 0) {
    studentCount = batchStudents.length;
  }

  if (studentCount === undefined && text) {
    const countMatch = text.match(/(\d+)\s+students?/i);
    if (countMatch?.[1]) {
      studentCount = parseInt(countMatch[1], 10);
    }
  }

  // Determine classesSummary
  let classesSummary: string | undefined;
  if (typeof entry.classesSummary === 'string' && entry.classesSummary.trim()) {
    classesSummary = entry.classesSummary.trim();
  } else if (Array.isArray(entry.classes) && entry.classes.length > 0) {
    classesSummary = entry.classes.join(', ');
  } else if (typeof entry.classes === 'string' && entry.classes.trim()) {
    classesSummary = entry.classes.trim();
  } else if (typeof metaObj.classesSummary === 'string' && metaObj.classesSummary.trim()) {
    classesSummary = metaObj.classesSummary.trim();
  } else if (Array.isArray(metaObj.classes) && metaObj.classes.length > 0) {
    classesSummary = metaObj.classes.join(', ');
  }

  if (!classesSummary && batchStudents.length > 0) {
    const uniqueClasses = Array.from(
      new Set(batchStudents.map((s) => s.class).filter(Boolean))
    ).sort();
    if (uniqueClasses.length > 0) {
      classesSummary = uniqueClasses.map((c) => `Class ${c}`).join(', ');
    }
  }

  if (!classesSummary && text) {
    const clsMatch = text.match(/classes?\s*[:=]\s*([^.;\n]+)/i);
    if (clsMatch?.[1]) {
      classesSummary = clsMatch[1].trim();
    }
  }

  const pendingRequestCount = batchRequests.filter((r) => r.status === 'Pending').length;
  const totalRequestCount = batchRequests.length;

  return {
    isBulk,
    importBatchId,
    importSource: rawSource ? normalizeImportSource(rawSource) : batchStudents[0]?.importSource ? normalizeImportSource(batchStudents[0].importSource) : undefined,
    studentCount,
    classesSummary,
    pendingRequestCount,
    totalRequestCount,
  };
}

export function formatClassesSummary(items: Array<{ class?: string }>): string {
  const uniqueClasses = Array.from(new Set(items.map((i) => i.class).filter(Boolean))).sort();
  if (uniqueClasses.length === 0) return '—';
  if (uniqueClasses.length <= 4) {
    return uniqueClasses.map((c) => `Class ${c}`).join(', ');
  }
  return `${uniqueClasses.slice(0, 3).map((c) => `Class ${c}`).join(', ')} +${uniqueClasses.length - 3} more`;
}

/**
 * Resolves any photo URL or Base64 payload written by Teacher App or Admin Panel.
 */
export function getStudentPhotoSrc(raw: Record<string, any> | Student | null | undefined): string {
  if (!raw) return '';
  const r = raw as Record<string, any>;
  const candidates = [
    r.photoUrl,
    r.photoURL,
    r.imageUrl,
    r.imageURL,
    r.studentPhotoUrl,
    r.photo,
    r.profilePhoto,
    r.photoBase64,
    r.imageBase64,
    r.photoData,
  ];
  for (const cand of candidates) {
    if (typeof cand !== 'string') continue;
    const val = cand.trim();
    if (!val) continue;
    if (
      val.startsWith('http://') ||
      val.startsWith('https://') ||
      val.startsWith('data:image/') ||
      val.startsWith('blob:')
    ) {
      return val;
    }
    // Raw base64 string without data: prefix
    if (val.length > 64 && !val.includes(' ') && /^[A-Za-z0-9+/=]+$/.test(val.slice(0, 64))) {
      return `data:image/jpeg;base64,${val}`;
    }
  }
  return '';
}

/**
 * Normalizes student records written by either the Teacher App or Admin Panel
 * so studentName, class, photoUrl, photoFileName, and idCardStatus always render reliably.
 */
export function normalizeStudentRecord(id: string, raw: Record<string, any>): Student {
  const photoUrl = getStudentPhotoSrc(raw);
  const studentName = String(raw.studentName || raw.fullName || raw.name || '').trim();
  const studentClass = String(raw.class || raw.className || '').trim();
  const dob = String(raw.dob || raw.dateOfBirth || '').trim();

  return {
    ...(raw as Student),
    id,
    schoolId: String(raw.schoolId || '').trim(),
    studentName,
    admissionNumber: String(raw.admissionNumber || '').trim(),
    class: studentClass,
    section: String(raw.section || '').trim(),
    rollNumber: String(raw.rollNumber || '').trim(),
    academicSession: String(raw.academicSession || '').trim(),
    dob,
    gender: String(raw.gender || '').trim(),
    fatherName: String(raw.fatherName || '').trim(),
    motherName: String(raw.motherName || '').trim(),
    parentMobile: String(raw.parentMobile || raw.mobile || '').trim(),
    bloodGroup: String(raw.bloodGroup || '').trim(),
    address: String(raw.address || '').trim(),
    photoUrl,
    photoFileName: String(
      raw.photoFileName || raw.photoName || raw.imageName || raw.imageFileName || ''
    ).trim(),
    addedByTeacher: String(raw.addedByTeacher || raw.teacherName || '').trim(),
    idCardStatus: (raw.idCardStatus || 'Pending') as Student['idCardStatus'],
    dateAdded: raw.dateAdded || raw.createdAt || '',
  };
}

export function resolveEntrySchoolInfo(
  entry: ActivityLog | AppNotification,
  schoolMap: Map<string, School>,
  students: Student[]
): { schoolId: string; schoolName: string; schoolCode: string } {
  const meta = entry.metadata || {};
  let schoolId = String(entry.schoolId || meta.schoolId || '').trim();
  if (!schoolId && 'studentId' in entry && entry.studentId) {
    const stu = students.find((s) => s.id === entry.studentId);
    if (stu?.schoolId) schoolId = stu.schoolId;
  }
  if (!schoolId && entry.importBatchId) {
    const batchStu = students.find((s) => s.importBatchId === entry.importBatchId);
    if (batchStu?.schoolId) schoolId = batchStu.schoolId;
  }
  const schoolObj = schoolId ? schoolMap.get(schoolId) : undefined;
  const schoolName =
    schoolObj?.schoolName ||
    String(entry.schoolName || meta.schoolName || '').trim() ||
    (schoolId ? schoolId : 'System / Global');
  const schoolCode =
    schoolObj?.schoolCode || String(entry.schoolCode || meta.schoolCode || '').trim();
  return { schoolId, schoolName, schoolCode };
}
