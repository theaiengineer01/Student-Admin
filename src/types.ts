export interface AdminProfile {
  uid: string;
  email: string;
  name?: string;
  role?: string;
  active?: boolean;
  createdAt?: string;
}

export interface Teacher {
  id: string;
  schoolId: string;
  name?: string;
  teacherName?: string;
  email?: string;
  mobile?: string;
  phone?: string;
  classAssigned?: string;
  section?: string;
  status?: string;
  createdAt?: string;
}

export type StudentFormFieldKey =
  | 'fullName'
  | 'admissionNumber'
  | 'className'
  | 'photo'
  | 'section'
  | 'rollNumber'
  | 'academicSession'
  | 'dateOfBirth'
  | 'gender'
  | 'fatherName'
  | 'motherName'
  | 'parentMobile'
  | 'address'
  | 'bloodGroup';

export interface SchoolFormConfig {
  enabledFields: Record<StudentFormFieldKey, boolean>;
  adminLockedFields: Record<StudentFormFieldKey, boolean>;
  allowTeacherToggle: boolean;
}

export interface School {
  id: string;
  schoolName: string;
  schoolCode: string;
  username?: string;
  logoUrl: string;
  address: string;
  principalName: string;
  mobile: string;
  district: string;
  state: string;
  pin: string;
  academicSession: string;
  status: 'Active' | 'Inactive';
  enabledFields: {
    photo: boolean;
    admissionNumber: boolean;
    rollNumber: boolean;
    section: boolean;
    dob: boolean;
    bloodGroup: boolean;
    parentMobile: boolean;
    address: boolean;
  };
  formConfig?: SchoolFormConfig;
  createdAt: string;
  updatedAt?: any;
}

export interface SchoolAccount {
  id: string;
  schoolId: string;
  schoolCode?: string;
  schoolCodeLower?: string;
  schoolName?: string;
  username: string;
  usernameLower?: string;
  passwordSalt?: string;
  passwordHash?: string;
  hashAlgorithm?: string;
  hashFormat?: string;
  passwordUpdatedAt?: string;
  isLookupAlias?: boolean;
  status?: 'Active' | 'Inactive';
  active?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export type ImportSource = 'SINGLE' | 'EXCEL' | 'PHOTO_COMBO' | 'COMBO';

export interface Student {
  id: string;
  schoolId: string;
  studentName: string;
  admissionNumber: string;
  class: string;
  section: string;
  rollNumber: string;
  parentMobile: string;
  dob: string;
  gender: string;
  bloodGroup: string;
  fatherName?: string;
  motherName?: string;
  academicSession?: string;
  address: string;
  photoUrl: string;
  addedByTeacher: string;
  idCardStatus: 'Pending' | 'Accepted' | 'Rejected' | 'Generated';
  adminRemark?: string;
  dateAdded: string;
  archived?: boolean;
  importSource?: ImportSource;
  importBatchId?: string;
  photoFileName?: string;
  updatedAt?: any;
}

export interface IdCardRequest {
  id: string;
  schoolId: string;
  studentId: string;
  studentName: string;
  admissionNumber: string;
  class: string;
  status: 'Pending' | 'Accepted' | 'Rejected' | 'Generated';
  adminRemark?: string;
  requestedAt: string;
  updatedAt?: string;
  importSource?: ImportSource;
  importBatchId?: string;
  photoFileName?: string;
}

export interface ActivityLog {
  id: string;
  actor: string;
  action: string;
  details: string;
  timestamp: string;
  schoolId?: string;
  schoolName?: string;
  schoolCode?: string;
  studentId?: string;
  importBatchId?: string;
  importSource?: ImportSource;
  studentCount?: number;
  batchCount?: number;
  classesSummary?: string;
  classes?: string[] | string;
  metadata?: Record<string, any>;
}

export interface AppNotification {
  id: string;
  schoolId?: string;
  schoolName?: string;
  schoolCode?: string;
  title: string;
  message: string;
  read: boolean;
  createdAt: string;
  type?: string;
  action?: string;
  importBatchId?: string;
  importSource?: ImportSource;
  studentCount?: number;
  batchCount?: number;
  classesSummary?: string;
  classes?: string[] | string;
  metadata?: Record<string, any>;
}

export interface IdCardTemplate {
  id: string;
  schoolId: string;
  name?: string;
  frontColor: string;
  backColor: string;
  fontFamily: string;
  includeQr: boolean;
  includeStamp: boolean;
  includeSignature: boolean;
  principalSignatureUrl?: string;
  schoolStampUrl?: string;
  cardTitle?: string;
  backInstructions?: string;
  layout: 'standard' | 'modern' | 'compact';
  updatedAt?: string;
}
