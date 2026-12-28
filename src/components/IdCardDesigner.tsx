import React, { useState, useEffect } from 'react';
import { School, Student, IdCardTemplate } from '../types';
import { Check, Save, Plus, School as SchoolIcon, User } from 'lucide-react';
import { collection, doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db, writeActivityLog } from '../firebase';
import { getStudentPhotoSrc } from '../utils/importUtils';

interface IdCardDesignerProps {
  schools: School[];
  students: Student[];
  actorEmail: string;
}

function buildDefaultTemplate(schoolId: string, templateId = 'default'): IdCardTemplate {
  return {
    id: templateId,
    schoolId,
    name: templateId === 'default' ? 'Default Institutional Template' : `Template ${templateId}`,
    frontColor: '#0F2957',
    backColor: '#1D4ED8',
    fontFamily: 'Inter',
    includeQr: true,
    includeStamp: true,
    includeSignature: true,
    cardTitle: 'Student Identity Card',
    backInstructions: 'If found, please return to the school administration office.',
    layout: 'modern',
  };
}

export const IdCardDesigner: React.FC<IdCardDesignerProps> = ({ schools, students, actorEmail }) => {
  const [selectedSchoolId, setSelectedSchoolId] = useState<string>(schools[0]?.id || '');
  const [templates, setTemplates] = useState<IdCardTemplate[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('default');
  const [template, setTemplate] = useState<IdCardTemplate>(buildDefaultTemplate(schools[0]?.id || ''));
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!selectedSchoolId && schools.length > 0) {
      setSelectedSchoolId(schools[0].id);
    } else if (selectedSchoolId && schools.length > 0 && !schools.some(s => s.id === selectedSchoolId)) {
      setSelectedSchoolId(schools[0].id);
    }
  }, [schools, selectedSchoolId]);

  // Real-time listener on subcollection schools/{schoolId}/idCardTemplates
  useEffect(() => {
    if (!selectedSchoolId) {
      setTemplates([]);
      return;
    }
    const subColRef = collection(db, 'schools', selectedSchoolId, 'idCardTemplates');
    const unsub = onSnapshot(
      subColRef,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as IdCardTemplate);
        setTemplates(list);
        setSelectedTemplateId((prevId) => {
          if (list.length > 0) {
            const match = list.find((t) => t.id === prevId) || list[0];
            setTemplate({ ...buildDefaultTemplate(selectedSchoolId, match.id), ...match });
            return match.id;
          }
          setTemplate(buildDefaultTemplate(selectedSchoolId, 'default'));
          return 'default';
        });
      },
      (err) => {
        setError(`Failed to load templates: ${err.message}`);
      }
    );
    return () => unsub();
  }, [selectedSchoolId]);

  const activeSchool = schools.find(s => s.id === selectedSchoolId);
  const previewStudent = students.find(s => s.schoolId === selectedSchoolId && !s.archived) || null;

  const handleSelectTemplate = (tmplId: string) => {
    setSelectedTemplateId(tmplId);
    const found = templates.find(t => t.id === tmplId);
    if (found) {
      setTemplate({ ...buildDefaultTemplate(selectedSchoolId, tmplId), ...found });
    }
  };

  const handleNewTemplate = () => {
    const newId = `tmpl_${Date.now()}`;
    setSelectedTemplateId(newId);
    setTemplate({
      ...buildDefaultTemplate(selectedSchoolId, newId),
      name: `Custom Template ${templates.length + 1}`,
    });
  };

  const handleSaveTemplate = async () => {
    if (!selectedSchoolId) return;
    setSaving(true);
    setSuccess('');
    setError('');
    try {
      const tmplId = selectedTemplateId || 'default';
      const now = new Date().toISOString();
      const data: IdCardTemplate = {
        ...template,
        id: tmplId,
        schoolId: selectedSchoolId,
        updatedAt: now,
      };
      await setDoc(doc(db, 'schools', selectedSchoolId, 'idCardTemplates', tmplId), data, { merge: true });
      await writeActivityLog({
        actor: actorEmail,
        action: 'TEMPLATE_SAVED',
        schoolId: selectedSchoolId,
        details: `Saved ID card template "${data.name || tmplId}" under schools/${selectedSchoolId}/idCardTemplates/${tmplId}.`,
      });
      setSuccess(`Template saved to schools/${selectedSchoolId}/idCardTemplates/${tmplId}`);
      setTimeout(() => setSuccess(''), 3500);
    } catch (err: any) {
      setError(`Error saving template: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  if (schools.length === 0) {
    return (
      <div className="bg-white rounded-2xl border-2 border-dashed border-slate-200 p-12 text-center">
        <SchoolIcon className="w-10 h-10 text-slate-300 mx-auto mb-3" />
        <p className="text-sm font-bold text-slate-800">No schools available yet</p>
        <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
          Add or sync a school first to design templates under <span className="font-mono">schools/{'{schoolId}'}/idCardTemplates/{'{templateId}'}</span>.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-in">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 tracking-tight">School ID Card Template Designer</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Saved directly under <span className="font-mono text-slate-700">schools/{selectedSchoolId}/idCardTemplates/{selectedTemplateId}</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedSchoolId}
            onChange={(e) => setSelectedSchoolId(e.target.value)}
            className="bg-white border border-slate-200 text-xs font-bold text-slate-800 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] cursor-pointer shadow-sm"
          >
            {schools.map(s => (
              <option key={s.id} value={s.id}>{s.schoolName} ({s.schoolCode})</option>
            ))}
          </select>

          {templates.length > 0 && (
            <select
              value={selectedTemplateId}
              onChange={(e) => handleSelectTemplate(e.target.value)}
              className="bg-white border border-slate-200 text-xs font-semibold text-slate-700 rounded-xl px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] cursor-pointer shadow-sm"
            >
              {templates.map(t => (
                <option key={t.id} value={t.id}>{t.name || t.id}</option>
              ))}
              {!templates.some(t => t.id === selectedTemplateId) && (
                <option value={selectedTemplateId}>{template.name || selectedTemplateId} (Unsaved)</option>
              )}
            </select>
          )}

          <button
            type="button"
            onClick={handleNewTemplate}
            className="bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 font-medium px-3.5 py-2.5 rounded-xl shadow-xs transition flex items-center space-x-1.5 text-xs"
          >
            <Plus className="w-4 h-4" />
            <span>New</span>
          </button>

          <button
            onClick={handleSaveTemplate}
            disabled={saving}
            className="bg-[#1D4ED8] hover:bg-blue-700 disabled:bg-blue-400 text-white font-medium px-5 py-2.5 rounded-xl shadow transition flex items-center space-x-2 text-xs"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'Saving...' : 'Save Template'}</span>
          </button>
        </div>
      </div>

      {success && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 p-3.5 rounded-xl text-xs flex items-center space-x-2">
          <Check className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{success}</span>
        </div>
      )}

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 p-3.5 rounded-xl text-xs">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Designer Controls */}
        <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm space-y-5">
          <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">Template Customization</h3>

          <div className="space-y-4 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Template Name</label>
              <input
                type="text"
                value={template.name || ''}
                onChange={(e) => setTemplate({ ...template, name: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Card Header Title</label>
              <input
                type="text"
                value={template.cardTitle || ''}
                onChange={(e) => setTemplate({ ...template, cardTitle: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Primary Color (Front Background)</label>
              <div className="flex items-center space-x-3">
                <input
                  type="color"
                  value={template.frontColor}
                  onChange={(e) => setTemplate({ ...template, frontColor: e.target.value })}
                  className="w-10 h-10 rounded-xl border border-slate-200 cursor-pointer p-0.5 bg-white"
                />
                <input
                  type="text"
                  value={template.frontColor}
                  onChange={(e) => setTemplate({ ...template, frontColor: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Secondary Color (Accents)</label>
              <div className="flex items-center space-x-3">
                <input
                  type="color"
                  value={template.backColor}
                  onChange={(e) => setTemplate({ ...template, backColor: e.target.value })}
                  className="w-10 h-10 rounded-xl border border-slate-200 cursor-pointer p-0.5 bg-white"
                />
                <input
                  type="text"
                  value={template.backColor}
                  onChange={(e) => setTemplate({ ...template, backColor: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Card Layout Style</label>
              <select
                value={template.layout}
                onChange={(e) => setTemplate({ ...template, layout: e.target.value as IdCardTemplate['layout'] })}
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              >
                <option value="modern">Modern Institutional (Gradient)</option>
                <option value="standard">Classic Professional (Solid)</option>
                <option value="compact">Compact Minimalist</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Back Side Note</label>
              <textarea
                rows={2}
                value={template.backInstructions || ''}
                onChange={(e) => setTemplate({ ...template, backInstructions: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl"
              />
            </div>

            <div className="pt-3 border-t border-slate-100 space-y-2.5">
              <label className="block font-semibold text-slate-700">Security Elements & Badges</label>

              <label className="flex items-center space-x-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={template.includeQr}
                  onChange={(e) => setTemplate({ ...template, includeQr: e.target.checked })}
                  className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4"
                />
                <span className="text-slate-800 font-medium">Include Verification QR Code</span>
              </label>

              <label className="flex items-center space-x-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={template.includeStamp}
                  onChange={(e) => setTemplate({ ...template, includeStamp: e.target.checked })}
                  className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4"
                />
                <span className="text-slate-800 font-medium">Include Official School Stamp Seal</span>
              </label>

              <label className="flex items-center space-x-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={template.includeSignature}
                  onChange={(e) => setTemplate({ ...template, includeSignature: e.target.checked })}
                  className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4"
                />
                <span className="text-slate-800 font-medium">Include Principal Signature Line</span>
              </label>
            </div>
          </div>
        </div>

        {/* Live Card Preview (Front & Back) — Strictly Real School/Student Fields */}
        <div className="lg:col-span-2 bg-white rounded-2xl p-6 border border-slate-200 shadow-sm flex flex-col items-center justify-center">
          <span className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-2">Live CR80 Template Preview</span>
          <p className="text-[11px] text-slate-500 mb-6">
            {previewStudent
              ? `Previewing with live student record: ${previewStudent.studentName}`
              : 'No student records yet for this school — displaying field labels'}
          </p>

          <div className="flex flex-wrap gap-6 items-center justify-center w-full">
            {/* Front Preview */}
            <div
              style={{
                background: template.layout === 'standard'
                  ? template.frontColor
                  : `linear-gradient(to bottom, ${template.frontColor}, ${template.backColor})`
              }}
              className="w-[280px] h-[450px] text-white rounded-2xl shadow-2xl p-5 flex flex-col justify-between relative overflow-hidden border-2 border-white/20"
            >
              <div className="text-center space-y-1">
                {activeSchool?.logoUrl && (
                  <img
                    src={activeSchool.logoUrl}
                    alt={activeSchool.schoolName}
                    className="w-10 h-10 rounded-full object-cover mx-auto border border-white/60 mb-1"
                  />
                )}
                <span className="text-[9px] uppercase tracking-widest text-white/80 font-bold">
                  {template.cardTitle || 'Student Identity Card'}
                </span>
                <h4 className="text-sm font-extrabold tracking-tight uppercase">
                  {activeSchool?.schoolName || 'School Name'}
                </h4>
                <p className="text-[9px] text-white/80">{activeSchool?.academicSession || 'Session'}</p>
              </div>

              <div className="my-auto flex flex-col items-center space-y-2.5">
                {(() => {
                  const previewPhotoSrc = getStudentPhotoSrc(previewStudent);
                  return (
                    <>
                      <div className="w-24 h-24 rounded-2xl overflow-hidden border-4 border-white/80 shadow-lg bg-white flex items-center justify-center">
                        {previewPhotoSrc ? (
                          <img
                            src={previewPhotoSrc}
                            alt={previewStudent?.studentName || 'Student'}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <User className="w-10 h-10 text-slate-300" />
                        )}
                      </div>
                      <div className="text-center">
                        <h3 className="text-sm font-extrabold text-white">
                          {previewStudent?.studentName || 'Student Name'}
                        </h3>
                        <p className="text-[11px] font-semibold text-white/90">
                          Admission: {previewStudent?.admissionNumber || '—'}
                        </p>
                      </div>
                    </>
                  );
                })()}
              </div>

              <div className="bg-white/15 backdrop-blur-md rounded-xl p-2.5 grid grid-cols-2 gap-2 text-[10px]">
                <div>
                  <span className="text-white/70 block text-[8px] uppercase">Class & Sec</span>
                  <span className="font-bold">
                    {previewStudent ? `${previewStudent.class || '—'}${previewStudent.section ? ` - ${previewStudent.section}` : ''}` : 'Class - Sec'}
                  </span>
                </div>
                <div>
                  <span className="text-white/70 block text-[8px] uppercase">Roll Number</span>
                  <span className="font-bold">{previewStudent?.rollNumber || '—'}</span>
                </div>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-white/20 text-[9px] text-white/80">
                <span>{template.includeSignature ? 'Principal Signature' : ''}</span>
                <span>{template.includeStamp ? '★ OFFICIAL SEAL ★' : ''}</span>
              </div>
            </div>

            {/* Back Preview */}
            <div className="w-[280px] h-[450px] bg-slate-900 text-white rounded-2xl shadow-2xl p-6 flex flex-col justify-between relative overflow-hidden border-2 border-slate-700">
              <div className="space-y-2">
                <span className="text-[9px] uppercase tracking-widest text-slate-400 font-bold">Emergency & Details</span>
                <div className="bg-slate-800 p-3 rounded-xl space-y-2 text-[11px]">
                  <div>
                    <span className="text-slate-400 block text-[9px] uppercase">School Address</span>
                    <span className="font-medium">
                      {[activeSchool?.address, activeSchool?.district].filter(Boolean).join(', ') || '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[9px] uppercase">School Helpline</span>
                    <span className="font-medium">{activeSchool?.mobile || '—'}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[9px] uppercase">Date of Birth / Blood Group</span>
                    <span className="font-medium">
                      {previewStudent ? `${previewStudent.dob || '—'} • ${previewStudent.bloodGroup || '—'}` : 'DOB • Blood Group'}
                    </span>
                  </div>
                </div>
              </div>

              {template.includeQr && (
                <div className="flex flex-col items-center justify-center my-auto space-y-2">
                  <div className="w-24 h-24 bg-white p-2 rounded-xl flex items-center justify-center shadow">
                    <div className="w-full h-full bg-[#0F2957] rounded flex items-center justify-center text-[10px] font-mono text-white text-center p-1">
                      QR VERIFY
                    </div>
                  </div>
                  <span className="text-[9px] text-slate-400">Scan to verify student identity</span>
                </div>
              )}

              <div className="text-center text-[9px] text-slate-400 pt-3 border-t border-slate-800">
                {template.backInstructions || 'If found, please return to the school administration office.'}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
