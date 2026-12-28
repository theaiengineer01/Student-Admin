import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import { ref, getBlob } from 'firebase/storage';
import { storage } from '../firebase';
import { Student, School } from '../types';
import {
  getImportSourceMeta,
  getStudentPhotoSrc,
  sanitizePhotoFileName,
} from './importUtils';

function safeSheetName(name: string): string {
  const cleaned = name.replace(/[:\\/?*[\]]/g, ' ').trim();
  return (cleaned || 'Class').slice(0, 31);
}

function getFileExtFromUrl(url: string): string {
  if (!url) return 'jpg';
  if (url.startsWith('data:image/png')) return 'png';
  if (url.startsWith('data:image/webp')) return 'webp';
  if (url.startsWith('data:image/jpeg') || url.startsWith('data:image/jpg')) return 'jpg';
  const cleanUrl = url.split('?')[0].toLowerCase();
  if (cleanUrl.endsWith('.png')) return 'png';
  if (cleanUrl.endsWith('.webp')) return 'webp';
  if (cleanUrl.endsWith('.jpeg')) return 'jpg';
  return 'jpg';
}

function stripExt(name: string): string {
  return name.replace(/\.[^/.]+$/, '');
}

function resolveUniqueFilename(preferredName: string, usedNames: Set<string>): string {
  if (!usedNames.has(preferredName.toLowerCase())) {
    usedNames.add(preferredName.toLowerCase());
    return preferredName;
  }
  const dotIdx = preferredName.lastIndexOf('.');
  const base = dotIdx > 0 ? preferredName.slice(0, dotIdx) : preferredName;
  const ext = dotIdx > 0 ? preferredName.slice(dotIdx) : '';
  let counter = 2;
  let candidate = `${base}_${counter}${ext}`;
  while (usedNames.has(candidate.toLowerCase())) {
    counter += 1;
    candidate = `${base}_${counter}${ext}`;
  }
  usedNames.add(candidate.toLowerCase());
  return candidate;
}

/**
 * Computes one deterministic filename map shared across Excel, CSV, Single Download, and ZIP
 * so Photo 1.jpg / student.jpg matches the Photo File Name & Photo No column 1-to-1.
 */
export function buildStudentPhotoFilenameMap(
  students: Student[]
): Map<string, { fullName: string; baseName: string; photoSrc: string }> {
  const map = new Map<string, { fullName: string; baseName: string; photoSrc: string }>();
  const usedNames = new Set<string>();

  for (const stu of students) {
    const photoSrc = getStudentPhotoSrc(stu);
    const hasCustomName = Boolean(stu.photoFileName && stu.photoFileName.trim());
    if (!photoSrc && !hasCustomName) {
      map.set(stu.id, { fullName: '', baseName: '', photoSrc: '' });
      continue;
    }

    const ext = getFileExtFromUrl(photoSrc);
    const fallbackBase =
      (stu.admissionNumber || stu.rollNumber || stu.id).replace(/[^a-zA-Z0-9._-]/g, '_') || stu.id;
    const preferred = sanitizePhotoFileName(stu.photoFileName, fallbackBase, ext);
    const uniqueName = resolveUniqueFilename(preferred, usedNames);
    map.set(stu.id, {
      fullName: uniqueName,
      baseName: stripExt(uniqueName),
      photoSrc,
    });
  }

  return map;
}

function dataUrlToBlob(dataUrl: string): Blob {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) {
    throw new Error('Invalid Data URL format');
  }
  const meta = dataUrl.slice(0, commaIdx);
  const b64 = dataUrl.slice(commaIdx + 1).replace(/\s/g, '');
  const mimeMatch = meta.match(/^data:([^;]+);base64/i);
  const mime = mimeMatch?.[1] || 'image/jpeg';

  const byteChars = atob(b64);
  const byteArray = new Uint8Array(byteChars.length);
  for (let i = 0; i < byteChars.length; i++) {
    byteArray[i] = byteChars.charCodeAt(i);
  }
  return new Blob([byteArray], { type: mime });
}

export async function fetchPhotoBlob(photoSrc: string): Promise<Blob> {
  if (!photoSrc) {
    throw new Error('Missing photo source');
  }
  if (photoSrc.startsWith('data:')) {
    return dataUrlToBlob(photoSrc);
  }
  try {
    const response = await fetch(photoSrc);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.blob();
  } catch (fetchErr) {
    const match = photoSrc.match(/\/o\/([^?]+)/);
    if (match?.[1]) {
      const storagePath = decodeURIComponent(match[1]);
      return await getBlob(ref(storage, storagePath));
    }
    throw fetchErr;
  }
}

function csvEscape(val: string | undefined | null): string {
  const str = String(val ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportStudentsToExcel(students: Student[], school: School) {
  const wb = XLSX.utils.book_new();
  const photoMap = buildStudentPhotoFilenameMap(students);

  const mapRow = (s: Student) => {
    const sourceMeta = getImportSourceMeta(s.importSource);
    const photoMeta = photoMap.get(s.id) || { fullName: '', baseName: '', photoSrc: '' };
    return {
      'Admission No': s.admissionNumber || '',
      'Student Name': s.studentName || '',
      'Class': s.class || '',
      'Section': s.section || '',
      'Roll No': s.rollNumber || '',
      'Session': s.academicSession || school.academicSession || '',
      'DOB': s.dob || '',
      'Gender': s.gender || '',
      'Father Name': s.fatherName || '',
      'Mother Name': s.motherName || '',
      'Parent Mobile': s.parentMobile || '',
      'Blood Group': s.bloodGroup || '',
      'Address': s.address || '',
      'Photo No': photoMeta.baseName || '',
      'Photo File Name': photoMeta.fullName || '',
      'Photo URL': photoMeta.photoSrc && !photoMeta.photoSrc.startsWith('data:') ? photoMeta.photoSrc : photoMeta.photoSrc ? 'Embedded Data URL' : '',
      'Import Source': sourceMeta.label,
      'Import Batch ID': s.importBatchId || '',
      'ID Card Status': s.idCardStatus || 'Pending',
      'Added By Teacher': s.addedByTeacher || '',
      'Date Added': s.dateAdded || '',
    };
  };

  const allSheet = XLSX.utils.json_to_sheet(students.map(mapRow));
  XLSX.utils.book_append_sheet(wb, allSheet, 'All Students');

  const usedSheetNames = new Set<string>(['all students']);
  const classes = Array.from(new Set(students.map(s => s.class || 'Unassigned')));
  classes.forEach(cls => {
    const classStudents = students.filter(s => (s.class || 'Unassigned') === cls);
    const classSheet = XLSX.utils.json_to_sheet(classStudents.map(mapRow));
    let sheetName = safeSheetName(`Class ${cls}`);
    let suffix = 2;
    while (usedSheetNames.has(sheetName.toLowerCase())) {
      sheetName = safeSheetName(`Class ${cls} (${suffix})`.slice(0, 31));
      suffix += 1;
    }
    usedSheetNames.add(sheetName.toLowerCase());
    XLSX.utils.book_append_sheet(wb, classSheet, sheetName);
  });

  const safeName = (school.schoolName || 'School').replace(/[^a-zA-Z0-9]/g, '_');
  XLSX.writeFile(wb, `${safeName}_Students_Export.xlsx`);
}

export function exportStudentsToCSV(students: Student[], school: School) {
  const photoMap = buildStudentPhotoFilenameMap(students);

  const rows = students.map(s => {
    const sourceMeta = getImportSourceMeta(s.importSource);
    const photoMeta = photoMap.get(s.id) || { fullName: '', baseName: '', photoSrc: '' };
    return {
      'Admission No': s.admissionNumber || '',
      'Student Name': s.studentName || '',
      'Class': s.class || '',
      'Section': s.section || '',
      'Roll No': s.rollNumber || '',
      'Session': s.academicSession || school.academicSession || '',
      'DOB': s.dob || '',
      'Gender': s.gender || '',
      'Father Name': s.fatherName || '',
      'Mother Name': s.motherName || '',
      'Parent Mobile': s.parentMobile || '',
      'Blood Group': s.bloodGroup || '',
      'Address': s.address || '',
      'Photo No': photoMeta.baseName || '',
      'Photo File Name': photoMeta.fullName || '',
      'Photo URL': photoMeta.photoSrc && !photoMeta.photoSrc.startsWith('data:') ? photoMeta.photoSrc : photoMeta.photoSrc ? 'Embedded Data URL' : '',
      'Import Source': sourceMeta.label,
      'Import Batch ID': s.importBatchId || '',
      'ID Card Status': s.idCardStatus || 'Pending',
      'Added By Teacher': s.addedByTeacher || '',
      'Date Added': s.dateAdded || '',
    };
  });

  const ws = XLSX.utils.json_to_sheet(rows);
  const csv = XLSX.utils.sheet_to_csv(ws);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', `${(school.schoolName || 'School').replace(/[^a-zA-Z0-9]/g, '_')}_Students.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export async function downloadSingleStudentPhoto(stu: Student, exactFilename?: string) {
  const photoSrc = getStudentPhotoSrc(stu);
  if (!photoSrc) {
    throw new Error('No photo available for this student.');
  }
  const ext = getFileExtFromUrl(photoSrc);
  const fallbackBase =
    (stu.admissionNumber || stu.rollNumber || stu.id).replace(/[^a-zA-Z0-9._-]/g, '_') || stu.id;
  const filename = exactFilename || sanitizePhotoFileName(stu.photoFileName, fallbackBase, ext);
  const blob = await fetchPhotoBlob(photoSrc);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export async function downloadStudentPhotosZip(students: Student[], school: School) {
  const zip = new JSZip();
  const folder = zip.folder('student_photos');
  const photoMap = buildStudentPhotoFilenameMap(students);

  let mappingCsv =
    'PhotoNo,PhotoFileName,AdmissionNo,StudentName,Class,Section,RollNo,ImportSource,ImportBatchID\n';

  let photoCount = 0;
  for (const stu of students) {
    const meta = photoMap.get(stu.id);
    if (!meta || !meta.photoSrc) continue;
    photoCount += 1;
    const filename = meta.fullName;
    const sourceMeta = getImportSourceMeta(stu.importSource);

    mappingCsv +=
      [
        csvEscape(meta.baseName),
        csvEscape(filename),
        csvEscape(stu.admissionNumber),
        csvEscape(stu.studentName),
        csvEscape(stu.class),
        csvEscape(stu.section),
        csvEscape(stu.rollNumber),
        csvEscape(sourceMeta.label),
        csvEscape(stu.importBatchId || ''),
      ].join(',') + '\n';

    try {
      const blob = await fetchPhotoBlob(meta.photoSrc);
      folder?.file(filename, blob);
    } catch {
      folder?.file(
        `${filename}.missing.txt`,
        `Unable to fetch photo for ${stu.studentName} (${stu.admissionNumber}). URL: ${meta.photoSrc}`
      );
    }
  }

  if (photoCount === 0) {
    throw new Error('None of the selected students have uploaded photos.');
  }

  zip.file('photo_mapping.csv', mappingCsv);

  const content = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(content);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', `${(school.schoolName || 'School').replace(/[^a-zA-Z0-9]/g, '_')}_Photos.zip`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
