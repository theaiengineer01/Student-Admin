import * as XLSX from 'xlsx';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { storage } from '../firebase';
import { School } from '../types';
import { sanitizePhotoFileName } from './importUtils';

export interface ParsedExcelStudent {
  rowIndex: number;
  studentName: string;
  admissionNumber: string;
  class: string;
  section: string;
  rollNumber: string;
  academicSession: string;
  dob: string;
  gender: string;
  fatherName: string;
  motherName: string;
  parentMobile: string;
  bloodGroup: string;
  address: string;
  photoFileName: string;
}

export type PhotoMatchReason =
  | 'photoFileName'
  | 'admissionNumber'
  | 'rollNumber'
  | 'studentName'
  | 'manual'
  | 'none';

export interface ComboStudentRow extends ParsedExcelStudent {
  localId: string;
  matchedFile?: File;
  previewUrl?: string;
  matchReason: PhotoMatchReason;
}

function normalizeHeader(h: string): string {
  return String(h || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function normalizeToken(val: string): string {
  return String(val || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function formatExcelCellValue(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    const y = val.getFullYear();
    const m = String(val.getMonth() + 1).padStart(2, '0');
    const d = String(val.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return String(val).trim();
}

const HEADER_ALIASES: Record<keyof Omit<ParsedExcelStudent, 'rowIndex'>, string[]> = {
  studentName: ['studentname', 'fullname', 'name', 'student', 'childname', 'pupilname'],
  admissionNumber: [
    'admissionnumber',
    'admissionno',
    'admno',
    'admnumber',
    'admid',
    'regno',
    'registrationno',
    'registrationnumber',
    'scholarno',
    'srno',
    'id',
  ],
  class: ['class', 'classname', 'grade', 'std', 'standard'],
  section: ['section', 'sec', 'division', 'div'],
  rollNumber: ['rollnumber', 'rollno', 'roll'],
  academicSession: ['academicsession', 'session', 'academicyear', 'year'],
  dob: ['dob', 'dateofbirth', 'birthdate', 'birthday'],
  gender: ['gender', 'sex'],
  fatherName: ['fathername', 'fathersname', 'father', 'guardianname', 'guardian'],
  motherName: ['mothername', 'mothersname', 'mother'],
  parentMobile: [
    'parentmobile',
    'mobile',
    'mobileno',
    'mobilenumber',
    'phone',
    'phoneno',
    'contact',
    'contactno',
    'fathermobile',
    'whatsapp',
  ],
  bloodGroup: ['bloodgroup', 'blood', 'bg'],
  address: ['address', 'residentialaddress', 'fulladdress', 'homeaddress', 'city'],
  photoFileName: [
    'photofilename',
    'photoname',
    'photo',
    'image',
    'imagename',
    'imagefilename',
    'filename',
    'pic',
    'picture',
  ],
};

function pickField(normRow: Record<string, string>, aliases: string[]): string {
  for (const alias of aliases) {
    if (normRow[alias] !== undefined && normRow[alias] !== '') {
      return normRow[alias];
    }
  }
  return '';
}

export async function parseStudentExcelFile(
  file: File,
  defaultSession: string
): Promise<ParsedExcelStudent[]> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array', cellDates: true });
  const sheetName = wb.SheetNames[0];
  if (!sheetName) {
    throw new Error('The uploaded workbook contains no worksheets.');
  }
  const sheet = wb.Sheets[sheetName];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: '',
    raw: false,
  });

  const parsed: ParsedExcelStudent[] = [];

  rawRows.forEach((raw, idx) => {
    const normRow: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw)) {
      const nk = normalizeHeader(k);
      if (!nk) continue;
      normRow[nk] = formatExcelCellValue(v);
    }

    const row: ParsedExcelStudent = {
      rowIndex: idx + 2,
      studentName: pickField(normRow, HEADER_ALIASES.studentName),
      admissionNumber: pickField(normRow, HEADER_ALIASES.admissionNumber),
      class: pickField(normRow, HEADER_ALIASES.class),
      section: pickField(normRow, HEADER_ALIASES.section),
      rollNumber: pickField(normRow, HEADER_ALIASES.rollNumber),
      academicSession: pickField(normRow, HEADER_ALIASES.academicSession) || defaultSession,
      dob: pickField(normRow, HEADER_ALIASES.dob),
      gender: pickField(normRow, HEADER_ALIASES.gender),
      fatherName: pickField(normRow, HEADER_ALIASES.fatherName),
      motherName: pickField(normRow, HEADER_ALIASES.motherName),
      parentMobile: pickField(normRow, HEADER_ALIASES.parentMobile),
      bloodGroup: pickField(normRow, HEADER_ALIASES.bloodGroup),
      address: pickField(normRow, HEADER_ALIASES.address),
      photoFileName: pickField(normRow, HEADER_ALIASES.photoFileName),
    };

    const hasAnyValue = Object.entries(row).some(
      ([k, v]) => k !== 'rowIndex' && k !== 'academicSession' && Boolean(v)
    );
    if (hasAnyValue) {
      parsed.push(row);
    }
  });

  if (parsed.length === 0) {
    throw new Error('No student rows found in the uploaded sheet. Check headers and data rows.');
  }

  return parsed;
}

export function stripExtension(filename: string): string {
  return String(filename || '')
    .trim()
    .replace(/^.*[\\/]/, '')
    .replace(/\.[^/.]+$/, '');
}

export function autoMatchPhotosToRows(
  rows: ParsedExcelStudent[],
  files: File[]
): ComboStudentRow[] {
  const exactMap = new Map<string, File>();
  const baseLowerMap = new Map<string, File>();
  const normTokenMap = new Map<string, File>();

  for (const file of files) {
    const cleanName = file.name.trim().toLowerCase();
    const base = stripExtension(cleanName).toLowerCase();
    const token = normalizeToken(base);
    if (!exactMap.has(cleanName)) exactMap.set(cleanName, file);
    if (base && !baseLowerMap.has(base)) baseLowerMap.set(base, file);
    if (token && !normTokenMap.has(token)) normTokenMap.set(token, file);
  }

  return rows.map((row, idx) => {
    let matchedFile: File | undefined;
    let matchReason: PhotoMatchReason = 'none';

    const photoRaw = row.photoFileName.trim().toLowerCase();
    const photoBase = stripExtension(photoRaw).toLowerCase();
    const photoToken = normalizeToken(photoBase);

    const admRaw = row.admissionNumber.trim().toLowerCase();
    const admToken = normalizeToken(admRaw);

    const rollRaw = row.rollNumber.trim().toLowerCase();
    const classRollToken = normalizeToken(`${row.class}${row.section}${row.rollNumber}`);
    const nameToken = normalizeToken(row.studentName);

    if (photoRaw && exactMap.has(photoRaw)) {
      matchedFile = exactMap.get(photoRaw);
      matchReason = 'photoFileName';
    } else if (photoBase && baseLowerMap.has(photoBase)) {
      matchedFile = baseLowerMap.get(photoBase);
      matchReason = 'photoFileName';
    } else if (photoToken && normTokenMap.has(photoToken)) {
      matchedFile = normTokenMap.get(photoToken);
      matchReason = 'photoFileName';
    } else if (admRaw && baseLowerMap.has(admRaw)) {
      matchedFile = baseLowerMap.get(admRaw);
      matchReason = 'admissionNumber';
    } else if (admToken && normTokenMap.has(admToken)) {
      matchedFile = normTokenMap.get(admToken);
      matchReason = 'admissionNumber';
    } else if (classRollToken && normTokenMap.has(classRollToken)) {
      matchedFile = normTokenMap.get(classRollToken);
      matchReason = 'rollNumber';
    } else if (rollRaw && baseLowerMap.has(rollRaw)) {
      matchedFile = baseLowerMap.get(rollRaw);
      matchReason = 'rollNumber';
    } else if (nameToken && normTokenMap.has(nameToken)) {
      matchedFile = normTokenMap.get(nameToken);
      matchReason = 'studentName';
    }

    return {
      ...row,
      localId: `row_${idx}_${Date.now()}`,
      matchedFile,
      previewUrl: matchedFile ? URL.createObjectURL(matchedFile) : undefined,
      matchReason,
      photoFileName: matchedFile?.name || row.photoFileName || '',
    };
  });
}

export async function compressImageFile(
  file: File,
  maxDim = 560,
  quality = 0.8
): Promise<{ blob: Blob; dataUrl: string }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`Unable to decode image "${file.name}".`));
      el.src = objectUrl;
    });

    const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
    const width = Math.max(1, Math.round((img.width || maxDim) * scale));
    const height = Math.max(1, Math.round((img.height || maxDim) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas context unavailable');
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Failed to encode JPEG blob'))),
        'image/jpeg',
        quality
      );
    });
    return { blob, dataUrl };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function uploadStudentPhoto(
  schoolId: string,
  studentId: string,
  file: File,
  preferredFileName?: string
): Promise<{ photoUrl: string; photoFileName: string; usedStorage: boolean }> {
  const safeFileName = sanitizePhotoFileName(preferredFileName || file.name, studentId, 'jpg');
  const { blob, dataUrl } = await compressImageFile(file);

  try {
    const storagePath = `schools/${schoolId}/students/${studentId}_${safeFileName}`;
    const storageRef = ref(storage, storagePath);
    const uploadPromise = uploadBytes(storageRef, blob, { contentType: 'image/jpeg' }).then(
      () => getDownloadURL(storageRef)
    );
    const timeoutPromise = new Promise<never>((_, reject) =>
      window.setTimeout(() => reject(new Error('Storage upload timed out')), 7000)
    );
    const downloadUrl = await Promise.race([uploadPromise, timeoutPromise]);
    return {
      photoUrl: downloadUrl,
      photoFileName: safeFileName,
      usedStorage: true,
    };
  } catch {
    // Reliable fallback if Storage bucket CORS or rules block direct web upload
    return {
      photoUrl: dataUrl,
      photoFileName: safeFileName,
      usedStorage: false,
    };
  }
}

export function downloadSampleStudentExcel(school: School) {
  const session = school.academicSession || '2026-2027';
  const sampleRows = [
    {
      'Student Name': 'Aarav Sharma',
      'Admission No': '1001',
      'Class': '5',
      'Section': 'A',
      'Roll No': '12',
      'Academic Session': session,
      'Date of Birth': '2015-04-18',
      'Gender': 'Male',
      'Father Name': 'Rajesh Sharma',
      'Mother Name': 'Sunita Sharma',
      'Parent Mobile': '9876543210',
      'Blood Group': 'B+',
      'Address': '12 MG Road, Sector 4',
      'Photo File Name': '1001.jpg',
    },
    {
      'Student Name': 'Ananya Verma',
      'Admission No': '1002',
      'Class': '5',
      'Section': 'A',
      'Roll No': '13',
      'Academic Session': session,
      'Date of Birth': '2015-08-22',
      'Gender': 'Female',
      'Father Name': 'Vikas Verma',
      'Mother Name': 'Pooja Verma',
      'Parent Mobile': '9876501234',
      'Blood Group': 'O+',
      'Address': '45 Civil Lines',
      'Photo File Name': '1002.jpg',
    },
  ];
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(sampleRows);
  XLSX.utils.book_append_sheet(wb, ws, 'Students');
  const safeName = (school.schoolCode || school.schoolName || 'School').replace(/[^a-zA-Z0-9]/g, '_');
  XLSX.writeFile(wb, `${safeName}_Student_Import_Template.xlsx`);
}
