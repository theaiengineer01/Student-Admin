import React from 'react';
import { Lock, Unlock } from 'lucide-react';
import { SchoolFormConfig, StudentFormFieldKey } from '../types';
import { STUDENT_FORM_FIELDS } from '../utils/formConfigUtils';

interface FormFieldControlsProps {
  formConfig: SchoolFormConfig;
  onChange: (next: SchoolFormConfig) => void;
  compact?: boolean;
}

export const FormFieldControls: React.FC<FormFieldControlsProps> = ({
  formConfig,
  onChange,
  compact = false,
}) => {
  const enabledCount = STUDENT_FORM_FIELDS.filter((f) => formConfig.enabledFields[f.key]).length;
  const lockedCount = STUDENT_FORM_FIELDS.filter((f) => formConfig.adminLockedFields[f.key]).length;

  const toggleField = (key: StudentFormFieldKey) => {
    onChange({
      ...formConfig,
      enabledFields: {
        ...formConfig.enabledFields,
        [key]: !formConfig.enabledFields[key],
      },
    });
  };

  const toggleLock = (key: StudentFormFieldKey) => {
    onChange({
      ...formConfig,
      adminLockedFields: {
        ...formConfig.adminLockedFields,
        [key]: !formConfig.adminLockedFields[key],
      },
    });
  };

  const setAllEnabled = (value: boolean) => {
    const next = { ...formConfig.enabledFields };
    for (const f of STUDENT_FORM_FIELDS) next[f.key] = value;
    onChange({ ...formConfig, enabledFields: next });
  };

  const setAllLocked = (value: boolean) => {
    const next = { ...formConfig.adminLockedFields };
    for (const f of STUDENT_FORM_FIELDS) next[f.key] = value;
    onChange({ ...formConfig, adminLockedFields: next });
  };

  return (
    <div className="space-y-3.5">
      {/* allowTeacherToggle master switch */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-blue-50/70 border border-blue-200 rounded-xl p-3.5">
        <div className="min-w-0">
          <p className="text-xs font-bold text-[#0F2957]">Allow Teacher Toggle</p>
          <p className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">
            When ON, teachers can turn unlocked fields ON/OFF inside the Teacher App. Locked fields stay strictly controlled by Admin.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={formConfig.allowTeacherToggle}
          onClick={() =>
            onChange({
              ...formConfig,
              allowTeacherToggle: !formConfig.allowTeacherToggle,
            })
          }
          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors ${
            formConfig.allowTeacherToggle ? 'bg-[#1D4ED8]' : 'bg-slate-300'
          }`}
        >
          <span
            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
              formConfig.allowTeacherToggle ? 'translate-x-5' : 'translate-x-0'
            }`}
          />
        </button>
      </div>

      {/* Summary & bulk actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-2">
          <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">
            {enabledCount}/{STUDENT_FORM_FIELDS.length} ON
          </span>
          <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-semibold">
            {lockedCount}/{STUDENT_FORM_FIELDS.length} Locked
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setAllEnabled(true)}
            className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium transition-colors"
          >
            All ON
          </button>
          <button
            type="button"
            onClick={() => setAllEnabled(false)}
            className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium transition-colors"
          >
            All OFF
          </button>
          <button
            type="button"
            onClick={() => setAllLocked(true)}
            className="px-2 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 font-medium transition-colors"
          >
            Lock All
          </button>
          <button
            type="button"
            onClick={() => setAllLocked(false)}
            className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium transition-colors"
          >
            Unlock All
          </button>
        </div>
      </div>

      {/* All 14 fields — every single one toggleable ON/OFF AND individually lockable */}
      <div className={`grid grid-cols-1 sm:grid-cols-2 ${compact ? 'gap-2' : 'gap-2.5'}`}>
        {STUDENT_FORM_FIELDS.map((field) => {
          const isOn = formConfig.enabledFields[field.key];
          const isLocked = formConfig.adminLockedFields[field.key];
          return (
            <div
              key={field.key}
              className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border transition-colors ${
                isOn
                  ? 'bg-white border-blue-200 shadow-sm'
                  : 'bg-slate-50 border-slate-200 opacity-80'
              }`}
            >
              <label className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isOn}
                  onChange={() => toggleField(field.key)}
                  className="w-4 h-4 rounded text-[#1D4ED8] focus:ring-[#1D4ED8] shrink-0"
                />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-900 truncate">{field.label}</p>
                  <p className="text-[10px] font-mono text-slate-400 truncate">{field.key}</p>
                </div>
              </label>

              <button
                type="button"
                onClick={() => toggleLock(field.key)}
                title={
                  isLocked
                    ? `Locked by Admin (${field.key}) — click to unlock`
                    : `Unlocked (${field.key}) — click to lock`
                }
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-semibold border transition-colors shrink-0 ${
                  isLocked
                    ? 'bg-amber-50 border-amber-300 text-amber-800 hover:bg-amber-100'
                    : 'bg-slate-50 border-slate-200 text-slate-500 hover:bg-slate-100 hover:text-slate-700'
                }`}
              >
                {isLocked ? (
                  <>
                    <Lock className="w-3 h-3 shrink-0" />
                    <span>Locked</span>
                  </>
                ) : (
                  <>
                    <Unlock className="w-3 h-3 shrink-0" />
                    <span>Open</span>
                  </>
                )}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};
