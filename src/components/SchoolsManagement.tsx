import React, { useDeferredValue, useMemo, useState } from 'react';
import { School, SchoolAccount, SchoolFormConfig, Student, Teacher, IdCardTemplate } from '../types';
import {
  Plus,
  Search,
  MapPin,
  Phone,
  UserCheck,
  Key,
  ToggleLeft,
  ToggleRight,
  Trash2,
  Edit3,
  X,
  School as SchoolIcon,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertTriangle,
  Copy,
  Check,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { doc, setDoc, getDoc, getDocs, collection, query, where, deleteDoc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { auth, db, firebaseConfig, writeActivityLog } from '../firebase';
import { createSaltedPasswordHash, verifySaltedPasswordHash } from '../utils/cryptoUtils';
import { resolveSchoolFormConfig, toLegacyEnabledFields } from '../utils/formConfigUtils';
import { FormFieldControls } from './FormFieldControls';
import { formatDateTime } from '../utils/dateUtils';

interface SchoolsManagementProps {
  schools: School[];
  schoolAccounts: SchoolAccount[];
  teachers: Teacher[];
  students: Student[];
  actorEmail: string;
  onSelectSchoolWorkspace: (schoolId: string) => void;
}

export const SchoolsManagement: React.FC<SchoolsManagementProps> = ({
  schools,
  schoolAccounts,
  teachers,
  students,
  actorEmail,
  onSelectSchoolWorkspace,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearch = useDeferredValue(searchQuery);
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingSchool, setEditingSchool] = useState<School | null>(null);
  const [resetPwdSchool, setResetPwdSchool] = useState<School | null>(null);
  const [deleteTargetSchool, setDeleteTargetSchool] = useState<School | null>(null);
  const [newSchoolPassword, setNewSchoolPassword] = useState('');
  const [showModalPassword, setShowModalPassword] = useState(false);
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [modalError, setModalError] = useState('');
  const [resetError, setResetError] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Form state
  const [schoolName, setSchoolName] = useState('');
  const [schoolCode, setSchoolCode] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [address, setAddress] = useState('');
  const [principalName, setPrincipalName] = useState('');
  const [mobile, setMobile] = useState('');
  const [district, setDistrict] = useState('');
  const [state, setState] = useState('');
  const [pin, setPin] = useState('');
  const [academicSession, setAcademicSession] = useState('2026-2027');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [formConfig, setFormConfig] = useState<SchoolFormConfig>(() =>
    resolveSchoolFormConfig(null)
  );

  // O(1) lookup maps to eliminate O(N^2) filtering during renders
  const { accountMap, accountByIdMap, existingDocIdSet } = useMemo(() => {
    const map = new Map<string, SchoolAccount>();
    const byId = new Map<string, SchoolAccount>();
    const ids = new Set<string>();
    for (const acc of schoolAccounts) {
      ids.add(acc.id);
      byId.set(acc.id, acc);
      if (acc.isLookupAlias) continue;
      map.set(acc.schoolId || acc.id, acc);
      if (acc.id && acc.id !== acc.schoolId) map.set(acc.id, acc);
    }
    // Fallback for any legacy doc marked as alias without canonical entry
    for (const acc of schoolAccounts) {
      const key = acc.schoolId || acc.id;
      if (!map.has(key)) map.set(key, acc);
    }
    return { accountMap: map, accountByIdMap: byId, existingDocIdSet: ids };
  }, [schoolAccounts]);

  const [syncingAliases, setSyncingAliases] = useState(false);
  const [syncingSchoolId, setSyncingSchoolId] = useState<string | null>(null);
  const [showVerifyModal, setShowVerifyModal] = useState(false);
  const [verifyInput, setVerifyInput] = useState('');
  const [verifyLoading, setVerifyLoading] = useState(false);
  const [verifyError, setVerifyError] = useState('');
  const [verifyResult, setVerifyResult] = useState<{
    queryTerm: string;
    directDocExists: boolean;
    directDocHasPwd: boolean;
    directDocActive: boolean;
    directDocSchoolId: string;
    usernameMatches: number;
    usernameLowerMatches: number;
    schoolCodeMatches: number;
    schoolsMatches: number;
    teachersMatches: number;
  } | null>(null);

  const isSchoolSyncNeeded = (sch: School): boolean => {
    const acc = accountMap.get(sch.id);
    const uname = (acc?.username || sch.username || sch.schoolCode || '').trim().toLowerCase();
    const codeLower = (sch.schoolCode || '').trim().toLowerCase();
    if (!uname) return false;
    if ((sch.username || '').trim().toLowerCase() !== uname) return true;
    if (!acc || acc.usernameLower !== uname || acc.schoolCodeLower !== codeLower) return true;
    if (uname === sch.id) return false;
    const alias = accountByIdMap.get(uname);
    if (!alias) return true;
    if (alias.schoolId !== sch.id) return false; // owned by another school; handle manually
    if (alias.username !== uname || alias.usernameLower !== uname) return true;
    if (alias.schoolCodeLower !== codeLower) return true;
    if ((alias.passwordHash || '') !== (acc.passwordHash || '')) return true;
    if (Boolean(alias.active) !== (sch.status === 'Active')) return true;
    if ((alias.status || '') !== sch.status) return true;
    return false;
  };

  const schoolsNeedingAliasSync = useMemo(() => {
    return schools.filter((sch) => isSchoolSyncNeeded(sch));
  }, [schools, accountMap, accountByIdMap]);

  const studentCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const stu of students) {
      if (stu.archived) continue;
      map.set(stu.schoolId, (map.get(stu.schoolId) || 0) + 1);
    }
    return map;
  }, [students]);

  const teacherCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of teachers) {
      map.set(t.schoolId, (map.get(t.schoolId) || 0) + 1);
    }
    return map;
  }, [teachers]);

  const filteredSchools = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    if (!q) return schools;
    return schools.filter((s) => {
      const acc = accountMap.get(s.id);
      return (
        (s.schoolName || '').toLowerCase().includes(q) ||
        (s.schoolCode || '').toLowerCase().includes(q) ||
        (s.username || '').toLowerCase().includes(q) ||
        (s.id || '').toLowerCase().includes(q) ||
        (s.district || '').toLowerCase().includes(q) ||
        (acc?.username || '').toLowerCase().includes(q)
      );
    });
  }, [schools, deferredSearch, accountMap]);

  const showToast = (type: 'error' | 'success', text: string) => {
    setFeedback({ type, text });
    window.setTimeout(() => {
      setFeedback((prev) => (prev?.text === text ? null : prev));
    }, 5000);
  };

  const handleCopyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      window.setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      // Clipboard may be blocked in restricted iframe contexts
    }
  };

  const handleOpenAdd = () => {
    setEditingSchool(null);
    setModalError('');
    setShowModalPassword(false);
    setSchoolName('');
    setSchoolCode('');
    setLogoUrl('');
    setAddress('');
    setPrincipalName('');
    setMobile('');
    setDistrict('');
    setState('');
    setPin('');
    setAcademicSession('2026-2027');
    setUsername('');
    setPassword('');
    setFormConfig(resolveSchoolFormConfig(null));
    setShowAddModal(true);
  };

  const handleOpenEdit = (sch: School) => {
    const existingAcc = accountMap.get(sch.id);
    setEditingSchool(sch);
    setModalError('');
    setShowModalPassword(false);
    setSchoolName(sch.schoolName || '');
    setSchoolCode(sch.schoolCode || '');
    setLogoUrl(sch.logoUrl || '');
    setAddress(sch.address || '');
    setPrincipalName(sch.principalName || '');
    setMobile(sch.mobile || '');
    setDistrict(sch.district || '');
    setState(sch.state || '');
    setPin(sch.pin || '');
    setAcademicSession(sch.academicSession || '2026-2027');
    setUsername(existingAcc?.username || sch.username || (sch.schoolCode || '').toLowerCase());
    setPassword('');
    setFormConfig(resolveSchoolFormConfig(sch));
    setShowAddModal(true);
  };

  const handleSaveSchool = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError('');

    const cleanName = schoolName.trim();
    const cleanCode = schoolCode.trim().toUpperCase();
    const cleanUsername = (username || cleanCode).trim().toLowerCase();
    const cleanPassword = password.trim();

    if (!cleanName) {
      setModalError('Please enter a School Name.');
      return;
    }
    if (!cleanCode) {
      setModalError('Please enter a School Code.');
      return;
    }
    if (!cleanUsername) {
      setModalError('Please enter a login Username for the Teacher App.');
      return;
    }
    if (!editingSchool && cleanPassword.length < 4) {
      setModalError('Password must be at least 4 characters long.');
      return;
    }
    if (editingSchool && cleanPassword.length > 0 && cleanPassword.length < 4) {
      setModalError('New password must be at least 4 characters long (or leave blank to keep existing).');
      return;
    }

    setSaving(true);
    const schoolId = editingSchool ? editingSchool.id : `sch_${Date.now()}`;
    const existingAcc = editingSchool ? accountMap.get(editingSchool.id) : undefined;
    const now = new Date().toISOString();
    const status = editingSchool ? editingSchool.status : 'Active';

    const payloadFormConfig: SchoolFormConfig = {
      enabledFields: { ...formConfig.enabledFields },
      adminLockedFields: { ...formConfig.adminLockedFields },
      allowTeacherToggle: Boolean(formConfig.allowTeacherToggle),
    };
    const legacyEnabled = toLegacyEnabledFields(payloadFormConfig.enabledFields);

    const schoolData: School = {
      id: schoolId,
      schoolName: cleanName,
      schoolCode: cleanCode,
      username: cleanUsername,
      logoUrl: logoUrl.trim(),
      address: address.trim(),
      principalName: principalName.trim(),
      mobile: mobile.trim(),
      district: district.trim(),
      state: state.trim(),
      pin: pin.trim(),
      academicSession: academicSession.trim(),
      status,
      enabledFields: legacyEnabled,
      formConfig: payloadFormConfig,
      createdAt: editingSchool ? editingSchool.createdAt : now,
      updatedAt: serverTimestamp(),
    };

    let currentStep = `schools/${schoolId} (write)`;
    try {
      const conflictingAlias = accountByIdMap.get(cleanUsername);
      if (conflictingAlias && conflictingAlias.schoolId && conflictingAlias.schoolId !== schoolId) {
        setModalError(
          `Username "${cleanUsername}" is already used by another school (${conflictingAlias.schoolName || conflictingAlias.schoolId}). Choose a unique username.`
        );
        setSaving(false);
        return;
      }

      if (editingSchool) {
        await updateDoc(doc(db, 'schools', schoolId), {
          schoolName: cleanName,
          schoolCode: cleanCode,
          username: cleanUsername,
          logoUrl: logoUrl.trim(),
          address: address.trim(),
          principalName: principalName.trim(),
          mobile: mobile.trim(),
          district: district.trim(),
          state: state.trim(),
          pin: pin.trim(),
          academicSession: academicSession.trim(),
          status,
          enabledFields: legacyEnabled,
          formConfig: payloadFormConfig,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(doc(db, 'schools', schoolId), schoolData, { merge: true });
      }

      // Build complete schoolAccounts payload compatible with Teacher App login queries
      const accountPayload: Record<string, any> = {
        schoolId,
        schoolCode: cleanCode,
        schoolCodeLower: cleanCode.toLowerCase(),
        schoolName: cleanName,
        username: cleanUsername,
        usernameLower: cleanUsername,
        status,
        active: status === 'Active',
        createdAt: existingAcc?.createdAt || now,
        updatedAt: now,
      };

      let expectedHash = '';
      if (cleanPassword) {
        const { salt, hash, algorithm, hashFormat } = await createSaltedPasswordHash(cleanPassword);
        accountPayload.passwordSalt = salt;
        accountPayload.passwordHash = hash;
        accountPayload.hashAlgorithm = algorithm;
        accountPayload.hashFormat = hashFormat;
        accountPayload.passwordUpdatedAt = now;
        expectedHash = hash;
      }

      const accRef = doc(db, 'schoolAccounts', schoolId);
      currentStep = `schoolAccounts/${schoolId} (write)`;
      await setDoc(accRef, accountPayload, { merge: true });

      // Readback verify to guarantee password & username truly persisted in Firestore
      currentStep = `schoolAccounts/${schoolId} (read verify)`;
      const savedSnap = await getDoc(accRef);
      if (!savedSnap.exists()) {
        throw new Error('Verification failed: schoolAccounts document was not saved in Firestore.');
      }
      const savedData = savedSnap.data() as Record<string, any>;
      if (savedData.username !== cleanUsername) {
        throw new Error('Verification failed: saved username did not match.');
      }
      if (cleanPassword) {
        if (!savedData.passwordHash || !savedData.passwordSalt || savedData.passwordHash !== expectedHash) {
          throw new Error('Verification failed: password verifier did not persist in Firestore.');
        }
        const ok = await verifySaltedPasswordHash(cleanPassword, savedData.passwordSalt, savedData.passwordHash);
        if (!ok) {
          throw new Error('Verification failed: password hash check failed after saving.');
        }
      }

      // Dual-write direct username lookup doc (e.g., schoolAccounts/1149) so Teacher Apps
      // that look up by document(username) AND those that query whereEqualTo("username", ...) BOTH match.
      const prevUsername = (existingAcc?.username || editingSchool?.username || '').trim().toLowerCase();
      if (prevUsername && prevUsername !== cleanUsername && prevUsername !== schoolId) {
        try {
          const oldAliasRef = doc(db, 'schoolAccounts', prevUsername);
          const oldSnap = await getDoc(oldAliasRef);
          if (oldSnap.exists() && oldSnap.data()?.isLookupAlias) {
            await deleteDoc(oldAliasRef);
          }
        } catch {
          // ignore cleanup failure if rules restrict delete
        }
      }
      if (cleanUsername !== schoolId) {
        const aliasRef = doc(db, 'schoolAccounts', cleanUsername);
        currentStep = `schoolAccounts/${cleanUsername} (lookup alias write)`;
        await setDoc(
          aliasRef,
          {
            ...savedData,
            schoolId,
            schoolCode: cleanCode,
            schoolCodeLower: cleanCode.toLowerCase(),
            schoolName: cleanName,
            username: cleanUsername,
            usernameLower: cleanUsername,
            status,
            active: status === 'Active',
            isLookupAlias: true,
            updatedAt: now,
          },
          { merge: true }
        );

        currentStep = `schoolAccounts/${cleanUsername} (lookup alias read verify)`;
        const aliasSnap = await getDoc(aliasRef);
        if (!aliasSnap.exists()) {
          throw new Error(`Verification failed: lookup doc schoolAccounts/${cleanUsername} could not be verified.`);
        }
      }

      if (!editingSchool) {
        const tmpl: IdCardTemplate = {
          id: 'default',
          schoolId,
          name: 'Default Institutional Template',
          frontColor: '#0F2957',
          backColor: '#1D4ED8',
          fontFamily: 'Inter',
          includeQr: true,
          includeStamp: true,
          includeSignature: true,
          cardTitle: 'Student Identity Card',
          backInstructions: 'If found, please return to the school administration office.',
          layout: 'modern',
          updatedAt: now,
        };
        currentStep = `schools/${schoolId}/idCardTemplates/default (write)`;
        await setDoc(doc(db, 'schools', schoolId, 'idCardTemplates', 'default'), tmpl);
      }

      currentStep = 'activityLogs (write)';
      const logged = await writeActivityLog({
        actor: actorEmail,
        action: editingSchool ? 'SCHOOL_UPDATED' : 'SCHOOL_CREATED',
        schoolId,
        details: editingSchool
          ? `Updated profile & account (@${cleanUsername}${cleanPassword ? ', password rotated' : ''}) for ${cleanName} (${cleanCode}).`
          : `Registered new school ${cleanName} (${cleanCode}) with login username @${cleanUsername} and verified password hash.`,
      });

      setShowAddModal(false);
      const logNote = logged ? '' : ' (Audit log skipped: allow write on activityLogs in Firestore Rules.)';
      showToast(
        'success',
        editingSchool
          ? `Saved ${cleanName} (@${cleanUsername}${cleanPassword ? ' — new password verified' : ''}).${logNote}`
          : `School registered & credentials verified in Firestore (@${cleanUsername}).${logNote}`
      );
    } catch (err: any) {
      const uid = auth.currentUser?.uid || 'not-signed-in';
      const baseMsg = err?.message || 'Failed to save school or credentials in Firestore.';
      setModalError(`${baseMsg} [Step: ${currentStep} | Project: ${firebaseConfig.projectId} | UID: ${uid}]`);
    } finally {
      setSaving(false);
    }
  };

  const handleResetSchoolPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetError('');
    if (!resetPwdSchool) return;

    const cleanPassword = newSchoolPassword.trim();
    if (cleanPassword.length < 4) {
      setResetError('New password must be at least 4 characters long.');
      return;
    }

    setSaving(true);
    let currentStep = `schoolAccounts/${resetPwdSchool.id} (write)`;
    try {
      const existingAcc = accountMap.get(resetPwdSchool.id);
      const cleanUsername = (existingAcc?.username || resetPwdSchool.username || resetPwdSchool.schoolCode || '').trim().toLowerCase();
      const { salt, hash, algorithm, hashFormat } = await createSaltedPasswordHash(cleanPassword);
      const now = new Date().toISOString();
      const accRef = doc(db, 'schoolAccounts', resetPwdSchool.id);

      await setDoc(
        accRef,
        {
          schoolId: resetPwdSchool.id,
          schoolCode: (resetPwdSchool.schoolCode || '').trim().toUpperCase(),
          schoolCodeLower: (resetPwdSchool.schoolCode || '').trim().toLowerCase(),
          schoolName: resetPwdSchool.schoolName,
          username: cleanUsername,
          usernameLower: cleanUsername,
          status: resetPwdSchool.status,
          active: resetPwdSchool.status === 'Active',
          passwordSalt: salt,
          passwordHash: hash,
          hashAlgorithm: algorithm,
          hashFormat,
          passwordUpdatedAt: now,
          createdAt: existingAcc?.createdAt || now,
          updatedAt: now,
        },
        { merge: true }
      );

      // Verify password write persisted properly
      currentStep = `schoolAccounts/${resetPwdSchool.id} (read verify)`;
      const snap = await getDoc(accRef);
      if (!snap.exists()) {
        throw new Error('Verification failed: could not read back saved school account.');
      }
      const saved = snap.data() as Record<string, any>;
      const ok = await verifySaltedPasswordHash(cleanPassword, saved.passwordSalt || '', saved.passwordHash || '');
      if (!ok || saved.passwordHash !== hash) {
        throw new Error('Verification failed: saved password hash did not match.');
      }

      // Sync direct username lookup alias (e.g., schoolAccounts/1149)
      if (cleanUsername && cleanUsername !== resetPwdSchool.id) {
        const aliasRef = doc(db, 'schoolAccounts', cleanUsername);
        currentStep = `schoolAccounts/${cleanUsername} (lookup alias write)`;
        await setDoc(
          aliasRef,
          {
            ...saved,
            schoolId: resetPwdSchool.id,
            username: cleanUsername,
            usernameLower: cleanUsername,
            isLookupAlias: true,
            updatedAt: now,
          },
          { merge: true }
        );
        currentStep = `schoolAccounts/${cleanUsername} (lookup alias read verify)`;
        const aliasSnap = await getDoc(aliasRef);
        if (!aliasSnap.exists() || aliasSnap.data()?.passwordHash !== hash) {
          throw new Error(`Verification failed: lookup doc schoolAccounts/${cleanUsername} did not reflect new password.`);
        }
      }

      currentStep = 'activityLogs (write)';
      const logged = await writeActivityLog({
        actor: actorEmail,
        action: 'SCHOOL_PASSWORD_RESET',
        schoolId: resetPwdSchool.id,
        details: `Verified new password hash for ${resetPwdSchool.schoolName} (@${cleanUsername}).`,
      });

      setResetPwdSchool(null);
      setNewSchoolPassword('');
      setShowResetPassword(false);
      const logNote = logged ? '' : ' (Audit log skipped: allow write on activityLogs in Firestore Rules.)';
      showToast('success', `Password saved & verified for ${resetPwdSchool.schoolName} (@${cleanUsername}).${logNote}`);
    } catch (err: any) {
      const uid = auth.currentUser?.uid || 'not-signed-in';
      const baseMsg = err?.message || 'Failed to save new password.';
      setResetError(`${baseMsg} [Step: ${currentStep} | Project: ${firebaseConfig.projectId} | UID: ${uid}]`);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (sch: School) => {
    const newStatus = sch.status === 'Active' ? 'Inactive' : 'Active';
    const now = new Date().toISOString();
    try {
      await updateDoc(doc(db, 'schools', sch.id), {
        status: newStatus,
        updatedAt: now,
      });
      const acc = accountMap.get(sch.id);
      await setDoc(
        doc(db, 'schoolAccounts', sch.id),
        {
          schoolId: sch.id,
          status: newStatus,
          active: newStatus === 'Active',
          updatedAt: now,
        },
        { merge: true }
      );
      const aliasId = (acc?.username || '').trim().toLowerCase();
      if (aliasId && aliasId !== sch.id && existingDocIdSet.has(aliasId)) {
        await setDoc(
          doc(db, 'schoolAccounts', aliasId),
          { status: newStatus, active: newStatus === 'Active', updatedAt: now },
          { merge: true }
        );
      }
      await writeActivityLog({
        actor: actorEmail,
        action: 'SCHOOL_STATUS_CHANGED',
        schoolId: sch.id,
        details: `Changed status of ${sch.schoolName} (${sch.schoolCode}) to ${newStatus}.`,
      });
      showToast('success', `${sch.schoolName} marked as ${newStatus}.`);
    } catch (err: any) {
      showToast('error', `Error updating status: ${err.message}`);
    }
  };

  const syncSingleSchoolLoginRecord = async (sch: School) => {
    const acc = accountMap.get(sch.id);
    const cleanUsername = (acc?.username || sch.username || sch.schoolCode || '').trim().toLowerCase();
    if (!cleanUsername) {
      throw new Error(`School "${sch.schoolName}" has no username or school code.`);
    }
    const existingOwner = accountByIdMap.get(cleanUsername);
    if (existingOwner && existingOwner.schoolId && existingOwner.schoolId !== sch.id) {
      throw new Error(`Username "${cleanUsername}" is already linked to another school (${existingOwner.schoolName || existingOwner.schoolId}).`);
    }
    const now = new Date().toISOString();
    const basePayload: Record<string, any> = {
      ...(acc || {}),
      schoolId: sch.id,
      schoolCode: (sch.schoolCode || '').trim().toUpperCase(),
      schoolCodeLower: (sch.schoolCode || '').trim().toLowerCase(),
      schoolName: sch.schoolName,
      username: cleanUsername,
      usernameLower: cleanUsername,
      status: sch.status,
      active: sch.status === 'Active',
      updatedAt: now,
    };
    delete basePayload.id;
    await setDoc(doc(db, 'schools', sch.id), { username: cleanUsername, updatedAt: now }, { merge: true });
    await setDoc(doc(db, 'schoolAccounts', sch.id), { ...basePayload, isLookupAlias: false }, { merge: true });
    if (cleanUsername !== sch.id) {
      await setDoc(doc(db, 'schoolAccounts', cleanUsername), { ...basePayload, isLookupAlias: true }, { merge: true });
    }
    return cleanUsername;
  };

  const handleSyncSingleSchool = async (sch: School) => {
    setSyncingSchoolId(sch.id);
    try {
      const uname = await syncSingleSchoolLoginRecord(sch);
      showToast('success', `Synced login records for @${uname} (schoolAccounts/${uname}).`);
    } catch (err: any) {
      showToast('error', `Sync failed: ${err?.message || 'Permission denied.'}`);
    } finally {
      setSyncingSchoolId(null);
    }
  };

  const handleSyncAllAliases = async () => {
    if (schoolsNeedingAliasSync.length === 0) return;
    setSyncingAliases(true);
    try {
      let synced = 0;
      for (const sch of schoolsNeedingAliasSync) {
        await syncSingleSchoolLoginRecord(sch);
        synced++;
      }
      showToast('success', `Synced direct login records for ${synced} school${synced === 1 ? '' : 's'}.`);
    } catch (err: any) {
      showToast('error', `Failed to sync login records: ${err?.message || 'Permission denied.'}`);
    } finally {
      setSyncingAliases(false);
    }
  };

  const runVerifyUsername = async (rawTerm: string) => {
    const term = rawTerm.trim();
    const lower = term.toLowerCase();
    const upper = term.toUpperCase();
    setVerifyError('');
    setVerifyResult(null);
    if (!lower) {
      setVerifyError('Enter a username or school code (e.g., 1149).');
      return;
    }
    setVerifyLoading(true);
    try {
      const [directSnap, uSnap, ulSnap, codeSnap, schSnap, tSnap] = await Promise.all([
        getDoc(doc(db, 'schoolAccounts', lower)),
        getDocs(query(collection(db, 'schoolAccounts'), where('username', '==', lower))),
        getDocs(query(collection(db, 'schoolAccounts'), where('usernameLower', '==', lower))),
        getDocs(query(collection(db, 'schoolAccounts'), where('schoolCode', '==', upper))),
        getDocs(query(collection(db, 'schools'), where('username', '==', lower))),
        getDocs(query(collection(db, 'teachers'), where('username', '==', lower))),
      ]);
      const directData = directSnap.exists() ? (directSnap.data() as Record<string, any>) : null;
      setVerifyResult({
        queryTerm: lower,
        directDocExists: directSnap.exists(),
        directDocHasPwd: Boolean(directData?.passwordHash && directData?.passwordSalt),
        directDocActive: directData ? directData.active !== false && directData.status !== 'Inactive' : false,
        directDocSchoolId: directData?.schoolId || '',
        usernameMatches: uSnap.size,
        usernameLowerMatches: ulSnap.size,
        schoolCodeMatches: codeSnap.size,
        schoolsMatches: schSnap.size,
        teachersMatches: tSnap.size,
      });
    } catch (err: any) {
      setVerifyError(err?.message || 'Failed to verify username in Firestore.');
    } finally {
      setVerifyLoading(false);
    }
  };

  const handleOpenVerifyModal = (prefill = '') => {
    setVerifyInput(prefill);
    setVerifyError('');
    setVerifyResult(null);
    setShowVerifyModal(true);
    if (prefill.trim()) {
      void runVerifyUsername(prefill);
    }
  };

  const handleConfirmDeleteSchool = async () => {
    if (!deleteTargetSchool) return;
    setDeleting(true);
    try {
      const targetId = deleteTargetSchool.id;
      const aliasIdsToDelete = new Set<string>();
      const acc = accountMap.get(targetId);
      const accUname = (acc?.username || '').trim().toLowerCase();
      const schUname = (deleteTargetSchool.username || '').trim().toLowerCase();
      if (accUname && accUname !== targetId) aliasIdsToDelete.add(accUname);
      if (schUname && schUname !== targetId) aliasIdsToDelete.add(schUname);
      for (const a of schoolAccounts) {
        if (a.schoolId === targetId && a.id !== targetId) {
          aliasIdsToDelete.add(a.id);
        }
      }
      await deleteDoc(doc(db, 'schools', targetId));
      await deleteDoc(doc(db, 'schoolAccounts', targetId));
      for (const aliasId of aliasIdsToDelete) {
        if (existingDocIdSet.has(aliasId)) {
          const aliasDoc = accountByIdMap.get(aliasId);
          if (!aliasDoc?.schoolId || aliasDoc.schoolId === targetId) {
            try {
              await deleteDoc(doc(db, 'schoolAccounts', aliasId));
            } catch {
              // ignore if already removed
            }
          }
        }
      }
      await writeActivityLog({
        actor: actorEmail,
        action: 'SCHOOL_DELETED',
        schoolId: deleteTargetSchool.id,
        schoolName: deleteTargetSchool.schoolName,
        schoolCode: deleteTargetSchool.schoolCode,
        details: `Deleted school record ${deleteTargetSchool.schoolName} (${deleteTargetSchool.schoolCode}).`,
      });
      showToast('success', `School ${deleteTargetSchool.schoolName} deleted.`);
      setDeleteTargetSchool(null);
    } catch (err: any) {
      showToast('error', `Error deleting school: ${err.message}`);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6 animate-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 tracking-tight">School Management & Account Provisioning</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Register institutions, verify saved Teacher App login credentials, and open isolated workspaces.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleOpenVerifyModal('')}
            className="bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 font-semibold px-3.5 py-2.5 rounded-xl transition-colors flex items-center justify-center space-x-2 text-xs"
          >
            <ShieldCheck className="w-4 h-4 text-[#1D4ED8]" />
            <span>Verify Username</span>
          </button>
          {schoolsNeedingAliasSync.length > 0 && (
            <button
              type="button"
              disabled={syncingAliases}
              onClick={handleSyncAllAliases}
              className="bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 font-semibold px-3.5 py-2.5 rounded-xl transition-colors flex items-center justify-center space-x-2 text-xs"
            >
              <RefreshCw className={`w-4 h-4 ${syncingAliases ? 'animate-spin' : ''}`} />
              <span>{syncingAliases ? 'Syncing...' : `Sync Login Records (${schoolsNeedingAliasSync.length})`}</span>
            </button>
          )}
          <button
            onClick={handleOpenAdd}
            className="bg-[#1D4ED8] hover:bg-blue-700 text-white font-medium px-4 py-2.5 rounded-xl shadow-md transition-colors flex items-center justify-center space-x-2 text-xs"
          >
            <Plus className="w-4 h-4" />
            <span>Add New School</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl text-xs font-medium border flex items-center justify-between gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button type="button" onClick={() => setFeedback(null)} className="opacity-70 hover:opacity-100">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Search */}
      <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm flex items-center space-x-3">
        <Search className="w-4 h-4 text-slate-400 shrink-0" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search by school name, school code, username, or district..."
          className="w-full bg-transparent text-xs focus:outline-none text-slate-800 placeholder-slate-400"
        />
      </div>

      {/* Schools Grid or Empty State */}
      {filteredSchools.length === 0 ? (
        <div className="bg-white rounded-2xl border-2 border-dashed border-slate-200 p-12 text-center">
          <SchoolIcon className="w-10 h-10 text-slate-300 mx-auto mb-3" />
          <p className="text-sm font-bold text-slate-800">
            {schools.length === 0 ? 'No schools registered yet' : 'No schools match your search'}
          </p>
          <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
            {schools.length === 0
              ? 'Click "Add New School" to provision a school account and create its default ID card template.'
              : 'Try adjusting your search query.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-6">
          {filteredSchools.map((sch) => {
            const stuCount = studentCounts.get(sch.id) || 0;
            const teacherCount = teacherCounts.get(sch.id) || 0;
            const acc = accountMap.get(sch.id);
            const hasPassword = Boolean(acc?.passwordHash && acc?.passwordSalt);
            const savedUsername = acc?.username || '';
            return (
              <div
                key={sch.id}
                className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col justify-between hover:shadow-md transition-shadow"
              >
                <div className="p-6 space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center space-x-3 min-w-0">
                      {sch.logoUrl ? (
                        <img
                          src={sch.logoUrl}
                          alt={sch.schoolName}
                          loading="lazy"
                          decoding="async"
                          className="w-12 h-12 rounded-xl object-cover border border-slate-200 shadow-sm shrink-0"
                        />
                      ) : (
                        <div className="w-12 h-12 rounded-xl bg-blue-50 text-[#0F2957] border border-blue-200 flex items-center justify-center font-bold text-sm shrink-0">
                          {(sch.schoolName || 'S').slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold text-slate-900 leading-tight truncate">{sch.schoolName}</h3>
                        <span className="text-[10px] font-semibold text-blue-600 bg-blue-50 px-2 py-0.5 rounded-md mt-1 inline-block">
                          Code: {sch.schoolCode}
                        </span>
                      </div>
                    </div>
                    <button
                      onClick={() => handleToggleStatus(sch)}
                      title={`Status: ${sch.status} (click to toggle)`}
                      className="text-slate-400 hover:text-slate-700 transition-colors shrink-0"
                    >
                      {sch.status === 'Active' ? (
                        <ToggleRight className="w-7 h-7 text-emerald-500" />
                      ) : (
                        <ToggleLeft className="w-7 h-7 text-slate-400" />
                      )}
                    </button>
                  </div>

                  {/* Credential Sync Status Box */}
                  <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3 space-y-2 text-[11px]">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-slate-500 font-medium">Teacher Login Username</span>
                      <div className="flex items-center gap-1 min-w-0 max-w-full">
                        <span className="font-mono font-bold text-slate-900 truncate">
                          {savedUsername || 'Not set'}
                        </span>
                        {savedUsername && (
                          <button
                            type="button"
                            onClick={() => handleCopyText(`u-${sch.id}`, savedUsername)}
                            title="Copy username"
                            className="p-0.5 text-slate-400 hover:text-[#1D4ED8] shrink-0"
                          >
                            {copiedId === `u-${sch.id}` ? (
                              <Check className="w-3 h-3 text-emerald-600" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-slate-500 font-medium">Password Verifier</span>
                      {hasPassword ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold text-[10px] whitespace-nowrap">
                          <CheckCircle2 className="w-3 h-3 shrink-0" />
                          Saved (SHA-256)
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-semibold text-[10px] whitespace-nowrap">
                          <AlertTriangle className="w-3 h-3 shrink-0" />
                          Not Saved — Reset
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-slate-500 font-medium">Direct Login Lookup</span>
                      {(() => {
                        const needsSync = isSchoolSyncNeeded(sch);
                        const lookupKey = (acc?.username || sch.username || sch.schoolCode || '').trim().toLowerCase();
                        return needsSync ? (
                          <button
                            type="button"
                            disabled={syncingSchoolId === sch.id}
                            onClick={() => handleSyncSingleSchool(sch)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 font-semibold text-[10px] whitespace-nowrap transition-colors"
                          >
                            <RefreshCw className={`w-3 h-3 shrink-0 ${syncingSchoolId === sch.id ? 'animate-spin' : ''}`} />
                            {syncingSchoolId === sch.id ? 'Syncing...' : 'Sync Now'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleOpenVerifyModal(lookupKey)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 font-semibold text-[10px] whitespace-nowrap transition-colors"
                            title={`Verify schoolAccounts/${lookupKey} in Firestore`}
                          >
                            <CheckCircle2 className="w-3 h-3 shrink-0" />
                            Synced · Verify
                          </button>
                        );
                      })()}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-slate-500 font-medium">Account Doc ID</span>
                      <span
                        className="font-mono text-[10px] text-slate-600 truncate max-w-[160px]"
                        title={`schoolAccounts/${acc?.id || sch.id}`}
                      >
                        {acc?.id || sch.id}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-2 text-xs text-slate-600">
                    <div className="flex items-center space-x-2">
                      <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="truncate">
                        {[sch.address, sch.district].filter(Boolean).join(', ') || 'Address not specified'}
                      </span>
                    </div>
                    <div className="flex items-center space-x-2">
                      <UserCheck className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>Principal: {sch.principalName || 'N/A'}</span>
                    </div>
                    <div className="flex items-center space-x-2">
                      <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>{sch.mobile || 'N/A'}</span>
                    </div>
                  </div>

                  <div className="pt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 text-xs text-slate-500">
                    <span>
                      Session: <strong className="text-slate-800">{sch.academicSession || 'N/A'}</strong>
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold text-cyan-700 bg-cyan-50 px-2 py-0.5 rounded-lg text-[11px]">
                        {teacherCount} Teachers
                      </span>
                      <span className="font-semibold text-blue-600 bg-blue-50 px-2 py-0.5 rounded-lg text-[11px]">
                        {stuCount} Students
                      </span>
                    </div>
                  </div>
                </div>

                <div className="bg-slate-50 px-5 py-3 border-t border-slate-100 flex items-center justify-between">
                  <button
                    onClick={() => onSelectSchoolWorkspace(sch.id)}
                    className="bg-[#0F2957] hover:bg-blue-900 text-white font-medium px-4 py-2 rounded-xl text-xs shadow transition-colors"
                  >
                    Open Workspace
                  </button>
                  <div className="flex items-center space-x-1">
                    <button
                      onClick={() => {
                        setResetPwdSchool(sch);
                        setNewSchoolPassword('');
                        setResetError('');
                        setShowResetPassword(false);
                      }}
                      className="p-2 text-slate-500 hover:text-amber-600 hover:bg-white rounded-xl transition-colors"
                      title="Reset School Password"
                    >
                      <Key className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => handleOpenEdit(sch)}
                      className="p-2 text-slate-500 hover:text-[#1D4ED8] hover:bg-white rounded-xl transition-colors"
                      title="Edit School"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => setDeleteTargetSchool(sch)}
                      className="p-2 text-slate-500 hover:text-red-600 hover:bg-white rounded-xl transition-colors"
                      title="Delete School"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit School Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F2957]/60 p-3 sm:p-6">
          <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden border border-slate-200 animate-in">
            <div className="shrink-0 bg-gradient-to-r from-[#0F2957] to-[#1D4ED8] px-6 py-4 text-white flex items-center justify-between">
              <div className="min-w-0">
                <h3 className="text-base font-bold truncate">
                  {editingSchool ? 'Edit School Profile' : 'Register New School Account'}
                </h3>
                <p className="text-[11px] text-blue-100 truncate">
                  Profile, student form fields & Teacher App login credentials
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="text-white/80 hover:text-white p-1 rounded-lg hover:bg-white/10 transition-colors shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              id="school-profile-form"
              onSubmit={handleSaveSchool}
              noValidate
              autoComplete="off"
              className="flex-1 overflow-y-auto smooth-scroll p-5 sm:p-6 space-y-5"
            >

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                    School Name *
                  </label>
                  <input
                    type="text"
                    value={schoolName}
                    onChange={(e) => setSchoolName(e.target.value)}
                    placeholder="Enter school name"
                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                    School Code *
                  </label>
                  <input
                    type="text"
                    value={schoolCode}
                    onChange={(e) => setSchoolCode(e.target.value)}
                    placeholder="e.g. SCH001"
                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                  Logo URL (Optional)
                </label>
                <input
                  type="url"
                  value={logoUrl}
                  onChange={(e) => setLogoUrl(e.target.value)}
                  placeholder="https://firebasestorage.googleapis.com/..."
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                  Address
                </label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Street address"
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                    District
                  </label>
                  <input
                    type="text"
                    value={district}
                    onChange={(e) => setDistrict(e.target.value)}
                    placeholder="District"
                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                    State
                  </label>
                  <input
                    type="text"
                    value={state}
                    onChange={(e) => setState(e.target.value)}
                    placeholder="State"
                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                    PIN
                  </label>
                  <input
                    type="text"
                    value={pin}
                    onChange={(e) => setPin(e.target.value)}
                    placeholder="PIN"
                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                    Principal Name
                  </label>
                  <input
                    type="text"
                    value={principalName}
                    onChange={(e) => setPrincipalName(e.target.value)}
                    placeholder="Principal name"
                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                    Mobile
                  </label>
                  <input
                    type="text"
                    value={mobile}
                    onChange={(e) => setMobile(e.target.value)}
                    placeholder="Contact mobile"
                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                    Session
                  </label>
                  <input
                    type="text"
                    value={academicSession}
                    onChange={(e) => setAcademicSession(e.target.value)}
                    placeholder="2026-2027"
                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                </div>
              </div>

              <div className="border-t border-slate-200 pt-4 mt-4 space-y-3">
                <div>
                  <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider mb-1">
                    Teacher App School Login Credentials (Verified SHA-256 Hash)
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Synced to both <span className="font-mono">schoolAccounts/{'{schoolId}'}</span> and direct username lookup{' '}
                    <span className="font-mono">schoolAccounts/{'{username}'}</span> for instant Teacher App login.
                  </p>
                </div>

                {editingSchool && (() => {
                  const editAcc = accountMap.get(editingSchool.id);
                  const hasSavedPwd = Boolean(editAcc?.passwordHash && editAcc?.passwordSalt);
                  return hasSavedPwd ? (
                    <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl px-3.5 py-2.5 text-[11px] flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-bold">
                          Password is already SAVED & VERIFIED
                          {editAcc?.passwordUpdatedAt
                            ? ` (${formatDateTime(editAcc.passwordUpdatedAt)})`
                            : ''}
                        </p>
                        <p className="text-emerald-700 mt-0.5">
                          For security, saved passwords cannot be displayed as plain text. Leave the box below blank to keep it, or type a new password to replace it.
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-xl px-3.5 py-2.5 text-[11px] flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-bold">No password saved yet for this school!</p>
                        <p className="mt-0.5">
                          Enter a password (minimum 4 characters) below and click <strong>Update & Verify School</strong> to enable Teacher App login.
                        </p>
                      </div>
                    </div>
                  );
                })()}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                      Username *
                    </label>
                    <input
                      type="text"
                      autoComplete="off"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="e.g. 1149 or sch001"
                      className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                    />
                    <p className="text-[10px] text-slate-500 mt-1">
                      Saved exactly as:{' '}
                      <span className="font-mono font-bold text-[#0F2957]">
                        {(username || schoolCode || '').trim().toLowerCase() || '—'}
                      </span>
                    </p>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                      {editingSchool ? 'New Password (blank keeps current)' : 'Password *'}
                    </label>
                    <div className="relative">
                      <input
                        type={showModalPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Minimum 4 characters"
                        className="w-full pl-3.5 pr-10 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowModalPassword(!showModalPassword)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                        tabIndex={-1}
                      >
                        {showModalPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Dynamic Student Form Field Controls (All 14 fields + adminLockedFields + allowTeacherToggle) */}
              <div className="border-t border-slate-200 pt-4 space-y-3">
                <div>
                  <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider mb-1">
                    Student Form Field Control (All 14 Fields)
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Every field — including Full Name, Admission No & Class — can be toggled ON/OFF and individually locked in <span className="font-mono">adminLockedFields</span>.
                  </p>
                </div>
                <FormFieldControls formConfig={formConfig} onChange={setFormConfig} compact />
              </div>
            </form>

            {/* Sticky Modal Footer — Error always visible right above Save */}
            <div className="shrink-0 bg-slate-50 border-t border-slate-200 px-6 py-3.5 space-y-3">
              {modalError && (
                <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-3.5 py-2.5 text-xs flex items-start gap-2 break-words">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="min-w-0 break-all">{modalError}</span>
                </div>
              )}
              <div className="flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 bg-white border border-slate-200 text-slate-700 rounded-xl text-xs font-medium hover:bg-slate-100 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  form="school-profile-form"
                  disabled={saving}
                  className="px-5 py-2 bg-[#1D4ED8] hover:bg-blue-700 disabled:bg-blue-400 text-white rounded-xl text-xs font-semibold shadow-md transition-colors"
                >
                  {saving ? 'Saving & Verifying...' : editingSchool ? 'Update & Verify School' : 'Save & Provision School'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Reset School Password Modal */}
      {resetPwdSchool && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F2957]/60 p-3 sm:p-6">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full max-h-[90vh] flex flex-col overflow-hidden border border-slate-200 animate-in">
            <div className="shrink-0 bg-gradient-to-r from-[#0F2957] to-[#1D4ED8] px-6 py-4 text-white flex items-center justify-between">
              <h3 className="text-sm font-bold">Reset School Account Password</h3>
              <button
                type="button"
                onClick={() => setResetPwdSchool(null)}
                className="text-white/80 hover:text-white p-1 rounded-lg hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleResetSchoolPassword} noValidate autoComplete="off" className="flex-1 min-h-0 overflow-y-auto smooth-scroll p-6 space-y-4">
              {resetError && (
                <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-3.5 py-2.5 text-xs flex items-start gap-2 break-words">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="min-w-0 break-all">{resetError}</span>
                </div>
              )}

              <p className="text-xs text-slate-600 leading-relaxed">
                Enter a new password for <strong className="text-slate-900">{resetPwdSchool.schoolName}</strong> (
                <span className="font-mono font-semibold">
                  @{accountMap.get(resetPwdSchool.id)?.username || (resetPwdSchool.schoolCode || '').toLowerCase()}
                </span>
                ). It will be saved to <span className="font-mono">schoolAccounts/{resetPwdSchool.id}</span> and verified immediately.
              </p>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                  New Password *
                </label>
                <div className="relative">
                  <input
                    type={showResetPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={newSchoolPassword}
                    onChange={(e) => setNewSchoolPassword(e.target.value)}
                    placeholder="Minimum 4 characters"
                    className="w-full pl-3.5 pr-10 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowResetPassword(!showResetPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    tabIndex={-1}
                  >
                    {showResetPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setResetPwdSchool(null)}
                  className="px-4 py-2 border border-slate-200 rounded-xl text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 bg-[#1D4ED8] hover:bg-blue-700 disabled:bg-blue-400 text-white rounded-xl text-xs font-semibold shadow transition-colors"
                >
                  {saving ? 'Saving & Verifying...' : 'Save & Verify Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete School Confirmation Modal */}
      {deleteTargetSchool && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F2957]/60 p-3 sm:p-6">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full max-h-[90vh] flex flex-col overflow-hidden border border-slate-200 animate-in">
            <div className="shrink-0 bg-red-600 px-6 py-4 text-white flex items-center justify-between">
              <h3 className="text-sm font-bold">Delete School Account</h3>
              <button
                type="button"
                onClick={() => setDeleteTargetSchool(null)}
                className="text-white/80 hover:text-white p-1 rounded-lg hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto smooth-scroll p-6 space-y-4 text-xs text-slate-600">
              <p className="leading-relaxed">
                Delete <strong className="text-slate-900">{deleteTargetSchool.schoolName}</strong> (
                <span className="font-mono">{deleteTargetSchool.schoolCode}</span>) and its{' '}
                <span className="font-mono">schoolAccounts</span> login document?
              </p>
              <p className="text-[11px] bg-amber-50 border border-amber-200 text-amber-800 rounded-xl p-3">
                To also remove related students and ID cards, use <strong>Admin Settings & Reset → Reset School Data</strong>.
              </p>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setDeleteTargetSchool(null)}
                  className="px-4 py-2 border border-slate-200 rounded-xl font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={handleConfirmDeleteSchool}
                  className="px-4 py-2 bg-red-600 hover:bg-red-700 disabled:bg-red-400 text-white rounded-xl font-semibold transition-colors"
                >
                  {deleting ? 'Deleting...' : 'Delete School'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Verify Teacher App Username Modal */}
      {showVerifyModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F2957]/60 p-3 sm:p-6">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full max-h-[90vh] flex flex-col overflow-hidden border border-slate-200 animate-in">
            <div className="shrink-0 bg-gradient-to-r from-[#0F2957] to-[#1D4ED8] px-6 py-4 text-white flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold">Verify Teacher App Username</h3>
                <p className="text-[11px] text-blue-100">Project: {firebaseConfig.projectId}</p>
              </div>
              <button
                type="button"
                onClick={() => setShowVerifyModal(false)}
                className="text-white/80 hover:text-white p-1 rounded-lg hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto smooth-scroll p-6 space-y-4">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runVerifyUsername(verifyInput);
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={verifyInput}
                  onChange={(e) => setVerifyInput(e.target.value)}
                  placeholder="Enter username (e.g. 1149)"
                  className="flex-1 min-w-0 px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                />
                <button
                  type="submit"
                  disabled={verifyLoading}
                  className="px-4 py-2 bg-[#1D4ED8] hover:bg-blue-700 disabled:bg-blue-400 text-white rounded-xl text-xs font-semibold shrink-0"
                >
                  {verifyLoading ? 'Checking...' : 'Check'}
                </button>
              </form>

              {verifyError && (
                <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-3.5 py-2.5 text-xs flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="break-words min-w-0">{verifyError}</span>
                </div>
              )}

              {verifyResult && (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200">
                    <span className="font-semibold text-slate-700">
                      schoolAccounts/{verifyResult.queryTerm}
                    </span>
                    <span
                      className={`font-semibold text-[11px] px-2 py-0.5 rounded-full ${
                        verifyResult.directDocExists
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-red-100 text-red-700'
                      }`}
                    >
                      {verifyResult.directDocExists ? 'FOUND' : 'MISSING'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Password Hash Saved</span>
                    <span className={`font-semibold ${verifyResult.directDocHasPwd ? 'text-emerald-700' : 'text-amber-700'}`}>
                      {verifyResult.directDocHasPwd ? 'Yes (SHA-256)' : 'No'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Account Active</span>
                    <span className={`font-semibold ${verifyResult.directDocActive ? 'text-emerald-700' : 'text-red-600'}`}>
                      {verifyResult.directDocActive ? 'Active' : 'Inactive / Missing'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">where(username == '{verifyResult.queryTerm}')</span>
                    <span className="font-mono font-bold text-slate-800">{verifyResult.usernameMatches}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">where(usernameLower == '{verifyResult.queryTerm}')</span>
                    <span className="font-mono font-bold text-slate-800">{verifyResult.usernameLowerMatches}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">where(schoolCode == '{verifyResult.queryTerm.toUpperCase()}')</span>
                    <span className="font-mono font-bold text-slate-800">{verifyResult.schoolCodeMatches}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">schools (username match)</span>
                    <span className="font-mono font-bold text-slate-800">{verifyResult.schoolsMatches}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">teachers (username match)</span>
                    <span className="font-mono font-bold text-slate-800">{verifyResult.teachersMatches}</span>
                  </div>
                  {!verifyResult.directDocExists && (
                    <p className="pt-2 border-t border-slate-200 text-[11px] text-amber-800">
                      Click <strong>Sync Login Records</strong> or edit the school and set its login username to{' '}
                      <span className="font-mono font-bold">{verifyResult.queryTerm}</span>.
                    </p>
                  )}
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setShowVerifyModal(false)}
                  className="px-4 py-2 border border-slate-200 rounded-xl text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
