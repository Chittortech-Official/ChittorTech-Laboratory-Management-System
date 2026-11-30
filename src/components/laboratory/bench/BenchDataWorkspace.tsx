'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, RefreshCw } from 'lucide-react';
import type {
  BenchFormType,
  LaboratoryRecord,
  LaboratoryRequestSample,
  LaboratoryServiceRequest,
  UserProfile,
} from '@/types';
import { ChemicalBenchForm } from './ChemicalBenchForm';
import { MechanicalBenchForm } from './MechanicalBenchForm';
import { CHEMICAL_TEST_OPTIONS, MECHANICAL_TEST_OPTIONS } from '@/lib/laboratory/serviceRequestConstants';
import { formatDateDDMMYYYY } from '@/lib/laboratory/exportService';
import { UnsavedChangesModal, useGuardedNavigation } from './UnsavedChangesModal';

interface BenchDataWorkspaceProps {
  sampleId: string;
  initialFormType?: BenchFormType;
  user: UserProfile | null;
  onBack: () => void;
}

const ALL_PARAM_LABELS: Record<string, string> = {
  ...Object.fromEntries(MECHANICAL_TEST_OPTIONS.map((t) => [t.key, t.label])),
  ...Object.fromEntries(CHEMICAL_TEST_OPTIONS.map((t) => [t.key, t.label])),
};

const FORM_TITLES: Record<BenchFormType, string> = {
  chemical_opc: 'Chemical Analysis — OPC',
  chemical_ppc: 'Chemical Analysis — PPC',
  mechanical: 'Mechanical Testing',
};

function formatStatusBadge(raw?: string | null): string {
  if (!raw || raw === 'draft') return 'Draft';
  if (raw === 'pending_technical_review') return 'Pending Tech Review';
  if (raw === 'pending_qa_approval') return 'Pending QA';
  if (raw === 'returned_for_correction') return 'Returned';
  if (raw === 'finalized') return 'Finalized';
  return raw.replace(/_/g, ' ');
}

export const BenchDataWorkspace: React.FC<BenchDataWorkspaceProps> = ({
  sampleId,
  initialFormType,
  user,
  onBack,
}) => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [request, setRequest] = useState<LaboratoryServiceRequest | null>(null);
  const [sample, setSample] = useState<LaboratoryRequestSample | null>(null);
  const [applicableForms, setApplicableForms] = useState<BenchFormType[]>([]);
  const [recordsByForm, setRecordsByForm] = useState<Record<string, LaboratoryRecord>>({});
  const [activeForm, setActiveForm] = useState<BenchFormType | null>(initialFormType || null);
  const { guardAndRun, unsavedModalProps } = useGuardedNavigation();

  const loadBenchContext = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/bench-data?sampleId=${encodeURIComponent(sampleId)}`, {
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setError(data.error || 'Unable to load assigned sample bench data.');
        return;
      }
      setRequest(data.request);
      setSample(data.sample);
      setApplicableForms(data.applicableForms || []);
      setRecordsByForm(data.recordsByForm || {});
      setActiveForm((prev) => {
        const forms = (data.applicableForms || []) as BenchFormType[];
        if (initialFormType && forms.includes(initialFormType)) return initialFormType;
        if (prev && forms.includes(prev)) return prev;
        return forms[0] || null;
      });
    } catch (err: any) {
      setError(err?.message || 'Unable to connect to bench data service.');
    } finally {
      setLoading(false);
    }
  }, [sampleId]);

  useEffect(() => {
    loadBenchContext();
  }, [loadBenchContext]);

  if (loading) {
    return (
      <div className="bg-white rounded-lg border border-slate-200 p-6 text-center text-xs text-slate-500">
        <RefreshCw className="w-4 h-4 animate-spin mx-auto mb-1.5 text-blue-600" />
        Loading assigned sample bench sheet...
      </div>
    );
  }

  if (error || !sample || !request) {
    return (
      <div className="bg-white rounded-lg border border-rose-200 p-4 space-y-2.5">
        <p className="text-xs text-rose-700 font-semibold">{error || 'Sample not found.'}</p>
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-slate-200 text-xs font-semibold text-slate-700"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back to My Assigned Work
        </button>
      </div>
    );
  }

  const sampleCode =
    sample.sample_code_no || sample.sample_lab_id || sample.id.slice(0, 8).toUpperCase();
  const sampleDate = sample.date_of_receipt || request.request_date;
  const activeStatus = activeForm ? formatStatusBadge(recordsByForm[activeForm]?.workflow_status) : 'Not Started';

  return (
    <div className="space-y-3">
      {/* Compact Enterprise Sample Information Header */}
      <div className="bg-white rounded-lg border border-slate-200 shadow-2xs px-3.5 py-2.5 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px]">
            <button
              type="button"
              onClick={() => guardAndRun(onBack)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[12px] font-semibold text-slate-700"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back
            </button>
            <div>
              <span className="text-slate-500">Req #: </span>
              <strong className="font-mono text-slate-900">{request.request_number}</strong>
            </div>
            <div>
              <span className="text-slate-500">Sample: </span>
              <strong className="font-mono text-sky-800">{sampleCode}</strong>
            </div>
            <div>
              <span className="text-slate-500">Product: </span>
              <strong className="text-slate-900">{sample.product_type}</strong>
            </div>
            <div>
              <span className="text-slate-500">Date: </span>
              <strong className="text-slate-900">{formatDateDDMMYYYY(sampleDate)}</strong>
            </div>
            <div>
              <span className="text-slate-500">Tester: </span>
              <strong className="text-slate-900">{user?.fullName || 'Tester'}</strong>
            </div>
            <div>
              <span className="text-slate-500">Status: </span>
              <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-sky-50 text-sky-800 border border-sky-200">
                {activeStatus}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {applicableForms.map((f) => {
              const rec = recordsByForm[f];
              const isActive = activeForm === f;
              return (
                <button
                  key={f}
                  type="button"
                  onClick={() => {
                    if (f !== activeForm) {
                      guardAndRun(() => setActiveForm(f));
                    }
                  }}
                  className={`px-2.5 py-1 rounded text-[12px] font-semibold border transition-colors ${
                    isActive
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {FORM_TITLES[f]} ({rec?.workflow_status ? formatStatusBadge(rec.workflow_status) : 'Not Started'})
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px] text-slate-600 border-t border-slate-100 pt-1.5">
          {sample.sample_description && (
            <span>
              <strong className="text-slate-700">Description:</strong> {sample.sample_description}
            </span>
          )}
          {(sample.allotment_remarks || sample.special_instructions) && (
            <span>
              <strong className="text-slate-700">TM Instructions:</strong>{' '}
              {sample.allotment_remarks || sample.special_instructions}
            </span>
          )}
          <span>
            <strong className="text-slate-700">Requested Parameters:</strong>{' '}
            {[...(sample.chemical_tests || []), ...(sample.mechanical_tests || [])]
              .map((k) => ALL_PARAM_LABELS[k] || k)
              .join(', ')}
          </span>
        </div>
      </div>

      {/* Active Bench Form */}
      {(activeForm === 'chemical_opc' || activeForm === 'chemical_ppc') && (
        <ChemicalBenchForm
          key={`${sample.id}-${activeForm}`}
          sampleId={sample.id}
          requestNumber={request.request_number}
          sampleCode={sampleCode}
          productType={sample.product_type}
          sampleDescription={sample.sample_description}
          sampleDate={sampleDate}
          testerName={user?.fullName || 'Tester'}
          formType={activeForm}
          requestedTests={sample.chemical_tests || []}
          existingRecord={recordsByForm[activeForm] || null}
          onSaved={() => loadBenchContext(true)}
        />
      )}

      {activeForm === 'mechanical' && (
        <MechanicalBenchForm
          key={`${sample.id}-mechanical`}
          sampleId={sample.id}
          requestNumber={request.request_number}
          sampleCode={sampleCode}
          productType={sample.product_type}
          sampleDescription={sample.sample_description}
          sampleDate={sampleDate}
          testerName={user?.fullName || 'Tester'}
          requestedTests={sample.mechanical_tests || []}
          existingRecord={recordsByForm.mechanical || null}
          onSaved={() => loadBenchContext(true)}
        />
      )}

      <UnsavedChangesModal {...unsavedModalProps} />
    </div>
  );
};
