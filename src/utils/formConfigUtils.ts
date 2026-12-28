import { School, SchoolFormConfig, StudentFormFieldKey } from '../types';

export interface StudentFormFieldDef {
  key: StudentFormFieldKey;
  label: string;
  description: string;
}

export const STUDENT_FORM_FIELDS: readonly StudentFormFieldDef[] = [
  { key: 'fullName', label: 'Full Name', description: 'Student full name' },
  { key: 'admissionNumber', label: 'Admission No', description: 'Admission / enrollment ID' },
  { key: 'className', label: 'Class', description: 'Class / grade level' },
  { key: 'photo', label: 'Photo', description: 'Student portrait photo' },
  { key: 'section', label: 'Section', description: 'Class section / division' },
  { key: 'rollNumber', label: 'Roll No', description: 'Class roll number' },
  { key: 'academicSession', label: 'Academic Session', description: 'Academic year / session' },
  { key: 'dateOfBirth', label: 'Date of Birth', description: 'Student birth date' },
  { key: 'gender', label: 'Gender', description: 'Student gender' },
  { key: 'fatherName', label: "Father's Name", description: 'Father / guardian name' },
  { key: 'motherName', label: "Mother's Name", description: 'Mother name' },
  { key: 'parentMobile', label: 'Parent Mobile', description: 'Parent contact number' },
  { key: 'address', label: 'Address', description: 'Residential address' },
  { key: 'bloodGroup', label: 'Blood Group', description: 'Student blood group' },
] as const;

export const DEFAULT_ENABLED_FIELDS: Record<StudentFormFieldKey, boolean> = {
  fullName: true,
  admissionNumber: true,
  className: true,
  photo: true,
  section: true,
  rollNumber: true,
  academicSession: true,
  dateOfBirth: true,
  gender: true,
  fatherName: true,
  motherName: true,
  parentMobile: true,
  address: true,
  bloodGroup: true,
};

export const DEFAULT_ADMIN_LOCKED_FIELDS: Record<StudentFormFieldKey, boolean> = {
  fullName: false,
  admissionNumber: false,
  className: false,
  photo: false,
  section: false,
  rollNumber: false,
  academicSession: false,
  dateOfBirth: false,
  gender: false,
  fatherName: false,
  motherName: false,
  parentMobile: false,
  address: false,
  bloodGroup: false,
};

/**
 * Normalizes a school's formConfig from Firestore, supporting:
 * - New `schools/{schoolId}.formConfig` ({ enabledFields, adminLockedFields, allowTeacherToggle })
 * - Flat `formConfig.<fieldKey>` booleans
 * - Array or map formats for `adminLockedFields`
 * - Legacy `schools/{schoolId}.enabledFields` (8-field schema)
 */
export function resolveSchoolFormConfig(school?: Partial<School> | null): SchoolFormConfig {
  const rawConfig = (school?.formConfig || {}) as Record<string, any>;
  const rawEnabled = (rawConfig.enabledFields || {}) as Record<string, any>;
  const legacyEnabled = (school?.enabledFields || {}) as Record<string, any>;
  const rawLocked = rawConfig.adminLockedFields;

  const enabledFields: Record<StudentFormFieldKey, boolean> = { ...DEFAULT_ENABLED_FIELDS };
  const adminLockedFields: Record<StudentFormFieldKey, boolean> = { ...DEFAULT_ADMIN_LOCKED_FIELDS };

  const lockedSet = Array.isArray(rawLocked)
    ? new Set<string>(rawLocked.map((k) => String(k)))
    : null;

  for (const field of STUDENT_FORM_FIELDS) {
    const k = field.key;
    // Enabled resolution priority: formConfig.enabledFields[k] -> formConfig[k] -> legacy enabledFields
    if (typeof rawEnabled[k] === 'boolean') {
      enabledFields[k] = rawEnabled[k];
    } else if (typeof rawConfig[k] === 'boolean') {
      enabledFields[k] = rawConfig[k];
    } else if (k === 'dateOfBirth' && typeof legacyEnabled.dob === 'boolean') {
      enabledFields[k] = legacyEnabled.dob;
    } else if (typeof legacyEnabled[k] === 'boolean') {
      enabledFields[k] = legacyEnabled[k];
    } else {
      enabledFields[k] = true;
    }

    // Locked resolution: supports both map { field: boolean } and string[]
    if (lockedSet) {
      adminLockedFields[k] = lockedSet.has(k);
    } else if (rawLocked && typeof rawLocked === 'object' && typeof rawLocked[k] === 'boolean') {
      adminLockedFields[k] = rawLocked[k];
    } else {
      adminLockedFields[k] = false;
    }
  }

  return {
    enabledFields,
    adminLockedFields,
    allowTeacherToggle:
      typeof rawConfig.allowTeacherToggle === 'boolean' ? rawConfig.allowTeacherToggle : true,
  };
}

/**
 * Maps the 14-field formConfig back into the legacy 8-field `enabledFields` object
 * for backwards compatibility with older Teacher App readers.
 */
export function toLegacyEnabledFields(
  enabledFields: Record<StudentFormFieldKey, boolean>
): School['enabledFields'] {
  return {
    photo: enabledFields.photo,
    admissionNumber: enabledFields.admissionNumber,
    rollNumber: enabledFields.rollNumber,
    section: enabledFields.section,
    dob: enabledFields.dateOfBirth,
    bloodGroup: enabledFields.bloodGroup,
    parentMobile: enabledFields.parentMobile,
    address: enabledFields.address,
  };
}
