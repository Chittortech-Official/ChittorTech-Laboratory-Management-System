'use client';

import React, { useState } from 'react';
import {
  FilePlus,
  Plus,
  Trash2,
  Send,
  CheckCircle2,
  Building2,
  User,
  Calendar,
  Package,
  RefreshCw,
} from 'lucide-react';
import { CementProductType, UserProfile } from '@/types';
import {
  CEMENT_PRODUCT_TYPES,
  CHEMICAL_TEST_OPTIONS,
  computeBisWeekNumber,
  DEFAULT_CHITTORTECH_LAB_ADDRESS,
  getDefaultTestsForProduct,
  MECHANICAL_TEST_OPTIONS,
} from '@/lib/laboratory/serviceRequestConstants';
import { useConfirmationModal } from '@/contexts/ConfirmationModalContext';
import { broadcastWorkflowSync } from '@/lib/realtime/workflowSync';

interface DraftSampleRow {
  localId: string;
  product_type: CementProductType;
  sample_lab_id: string;
  sample_quantity_kg: string;
  mechanical_tests: string[];
  chemical_tests: string[];
}

interface TestRequestFormProps {
  user: UserProfile | null;
  onCreated: () => void;
}

function createSampleRow(product: CementProductType, idx: number): DraftSampleRow {
  const defaults = getDefaultTestsForProduct(product);
  return {
    localId: `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
    product_type: product,
    sample_lab_id: '',
    sample_quantity_kg: '5',
    mechanical_tests: [...defaults.mechanical],
    chemical_tests: [...defaults.chemical],
  };
}

export const TestRequestForm: React.FC<TestRequestFormProps> = ({ user, onCreated }) => {
  const { showSuccess, showError } = useConfirmationModal();
  const today = new Date().toISOString().split('T')[0];

  const [requestDate, setRequestDate] = useState(today);
  const [bisWeek, setBisWeek] = useState(String(computeBisWeekNumber(today)));
  const [labAddress, setLabAddress] = useState(DEFAULT_CHITTORTECH_LAB_ADDRESS);
  const [requesterType, setRequesterType] = useState<'internal' | 'external'>('internal');
  const [customerName, setCustomerName] = useState(user?.fullName || '');
  const [department, setDepartment] = useState('Quality Control');
  const [customerContact, setCustomerContact] = useState('');
  const [sampleDetails, setSampleDetails] = useState('Weekly Dispatch Sample');

  const [samples, setSamples] = useState<DraftSampleRow[]>([createSampleRow('OPC Grade 53', 1)]);

  const [testWitnessRequired, setTestWitnessRequired] = useState(false);
  const [remnantReturnRequired, setRemnantReturnRequired] = useState(false);
  const [conformityRequired, setConformityRequired] = useState(false);
  const [customerAck, setCustomerAck] = useState('');
  const [customerAckDate, setCustomerAckDate] = useState(today);

  const [submitting, setSubmitting] = useState(false);

  const handleDateChange = (val: string) => {
    setRequestDate(val);
    if (val) {
      setBisWeek(String(computeBisWeekNumber(val)));
    }
  };

  const addSample = () => {
    const nextProduct = CEMENT_PRODUCT_TYPES[samples.length % CEMENT_PRODUCT_TYPES.length];
    setSamples((prev) => [...prev, createSampleRow(nextProduct, prev.length + 1)]);
  };

  const removeSample = (localId: string) => {
    if (samples.length <= 1) return;
    setSamples((prev) => prev.filter((s) => s.localId !== localId));
  };

  const updateProductType = (localId: string, product: CementProductType) => {
    const defaults = getDefaultTestsForProduct(product);
    setSamples((prev) =>
      prev.map((s) =>
        s.localId === localId
          ? {
              ...s,
              product_type: product,
              mechanical_tests: [...defaults.mechanical],
              chemical_tests: [...defaults.chemical],
            }
          : s
      )
    );
  };

  const toggleTest = (localId: string, group: 'mechanical_tests' | 'chemical_tests', testKey: string) => {
    setSamples((prev) =>
      prev.map((s) => {
        if (s.localId !== localId) return s;
        const current = s[group];
        const exists = current.includes(testKey);
        return {
          ...s,
          [group]: exists ? current.filter((k) => k !== testKey) : [...current, testKey],
        };
      })
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    if (!requestDate || !customerName.trim() || !department.trim()) {
      showError({
        title: 'Missing Required Fields',
        message: 'Date of Test Request, Customer / Requester Name, and Department are mandatory.',
      });
      return;
    }

    for (let i = 0; i < samples.length; i++) {
      if (samples[i].mechanical_tests.length === 0 && samples[i].chemical_tests.length === 0) {
        showError({
          title: 'Select Testing Parameters',
          message: `Sample ${i + 1} (${samples[i].product_type}) must have at least one Mechanical or Chemical test selected.`,
        });
        return;
      }
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/laboratory-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          request_date: requestDate,
          bis_week_number: Number(bisWeek) || computeBisWeekNumber(requestDate),
          lab_address: labAddress.trim(),
          requester_type: requesterType,
          customer_name: customerName.trim(),
          department: department.trim(),
          customer_contact: customerContact.trim() || null,
          sample_details: sampleDetails.trim() || 'Weekly Dispatch Sample',
          test_witness_required: testWitnessRequired,
          remnant_return_required: remnantReturnRequired,
          conformity_statement_required: conformityRequired,
          customer_acknowledgement: customerAck.trim() || null,
          customer_ack_date: customerAckDate || null,
          samples: samples.map((s) => ({
            product_type: s.product_type,
            sample_lab_id: s.sample_lab_id.trim() || null,
            sample_quantity_kg: s.sample_quantity_kg ? Number(s.sample_quantity_kg) : null,
            mechanical_tests: s.mechanical_tests,
            chemical_tests: s.chemical_tests,
          })),
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to submit test request.');
      }

      broadcastWorkflowSync('requests');
      showSuccess({
        type: 'create',
        title: 'Test Request Submitted',
        message: `Request ${data.request?.request_number || ''} submitted for Technical Manager feasibility review.`,
        description: `${samples.length} sample(s) registered • Status: Pending Review`,
      });

      setSamples([createSampleRow('OPC Grade 53', 1)]);
      setCustomerAck('');
      onCreated();
    } catch (err: any) {
      showError({
        title: 'Submission Failed',
        message: err?.message || 'Unable to submit laboratory test request.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {/* Header Banner */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-blue-50 border border-blue-200 text-blue-600 flex items-center justify-center shrink-0">
            <FilePlus className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900">Test Request for Cement Testing</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              ChittorTech QA Laboratories &bull; Register internal department or external customer cement testing requests.
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-100 border border-slate-200 text-xs font-mono font-semibold text-slate-700 self-start sm:self-auto">
          Request #: Auto-Generated on Submit
        </span>
      </div>

      {/* General Information */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs space-y-4">
        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
          <Building2 className="w-3.5 h-3.5" /> General &amp; Customer Information
        </h4>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Date of Test Request <span className="text-rose-500">*</span>
            </label>
            <div className="relative">
              <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="date"
                required
                value={requestDate}
                onChange={(e) => handleDateChange(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white pl-9 pr-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              BIS Calendar Week No. <span className="text-rose-500">*</span>
            </label>
            <input
              type="number"
              min={1}
              max={53}
              required
              value={bisWeek}
              onChange={(e) => setBisWeek(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Request Type</label>
            <div className="grid grid-cols-2 gap-1.5">
              {(['internal', 'external'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setRequesterType(t)}
                  className={`py-2 px-2.5 rounded-xl text-xs font-semibold border transition-colors ${
                    requesterType === t
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  {t === 'internal' ? 'Internal Dept' : 'External Customer'}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Sample Details</label>
            <input
              type="text"
              value={sampleDetails}
              onChange={(e) => setSampleDetails(e.target.value)}
              placeholder="e.g. Weekly Dispatch Sample"
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Customer / Requester Name <span className="text-rose-500">*</span>
            </label>
            <div className="relative">
              <User className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                required
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Full name of requester"
                className="w-full rounded-xl border border-slate-300 bg-white pl-9 pr-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Department <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              placeholder="e.g. CSS-Marketing / Production"
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Customer Contact Details {requesterType === 'external' && '(Phone / Email)'}
            </label>
            <input
              type="text"
              value={customerContact}
              onChange={(e) => setCustomerContact(e.target.value)}
              placeholder="Phone or email (where applicable)"
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Laboratory Address</label>
            <input
              type="text"
              value={labAddress}
              onChange={(e) => setLabAddress(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            />
          </div>
        </div>
      </div>

      {/* Samples & Requested Testing Parameters */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <Package className="w-3.5 h-3.5" /> Samples &amp; Requested Testing Parameters
            </h4>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Checkboxes represent requested tests for each product sample (not test results).
            </p>
          </div>
          <button
            type="button"
            onClick={addSample}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-50 border border-blue-200 text-blue-700 hover:bg-blue-100 text-xs font-semibold transition-colors self-start sm:self-auto"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Product Sample
          </button>
        </div>

        {/* Sample Metadata Rows */}
        <div className="space-y-3">
          {samples.map((s, idx) => (
            <div
              key={s.localId}
              className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
            >
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Sample #{idx + 1} Product Type <span className="text-rose-500">*</span>
                </label>
                <select
                  value={s.product_type}
                  onChange={(e) => updateProductType(s.localId, e.target.value as CementProductType)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900"
                >
                  {CEMENT_PRODUCT_TYPES.map((pt) => (
                    <option key={pt} value={pt}>
                      {pt}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Sample Lab ID (if any)</label>
                <input
                  type="text"
                  value={s.sample_lab_id}
                  onChange={(e) =>
                    setSamples((prev) =>
                      prev.map((row) => (row.localId === s.localId ? { ...row, sample_lab_id: e.target.value } : row))
                    )
                  }
                  placeholder="Optional Lab ID"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Approx. Quantity (Kg)</label>
                <input
                  type="number"
                  step="0.1"
                  min="0.1"
                  value={s.sample_quantity_kg}
                  onChange={(e) =>
                    setSamples((prev) =>
                      prev.map((row) => (row.localId === s.localId ? { ...row, sample_quantity_kg: e.target.value } : row))
                    )
                  }
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-slate-600">
                  {s.mechanical_tests.length} Mech &bull; {s.chemical_tests.length} Chem
                </span>
                {samples.length > 1 && (
                  <button
                    type="button"
                    onClick={() => removeSample(s.localId)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 text-xs font-semibold"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Remove
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Mechanical & Chemical Parameter Matrix Table */}
        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-900 text-white text-[11px] font-bold uppercase tracking-wider">
                <th className="py-2.5 px-3">Parameter</th>
                <th className="py-2.5 px-3">UOM</th>
                <th className="py-2.5 px-3">Reference Method</th>
                {samples.map((s, idx) => (
                  <th key={s.localId} className="py-2.5 px-3 text-center whitespace-nowrap">
                    #{idx + 1} {s.product_type}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <tr className="bg-blue-50/70">
                <td colSpan={3 + samples.length} className="py-2 px-3 text-[11px] font-bold uppercase text-blue-900">
                  Mechanical Parameters
                </td>
              </tr>
              {MECHANICAL_TEST_OPTIONS.map((param) => (
                <tr key={param.key} className="hover:bg-slate-50/70">
                  <td className="py-2 px-3 font-medium text-slate-900">{param.label}</td>
                  <td className="py-2 px-3 font-mono text-slate-600">{param.unit}</td>
                  <td className="py-2 px-3 text-[11px] text-slate-500">{param.method}</td>
                  {samples.map((s) => (
                    <td key={s.localId} className="py-2 px-3 text-center">
                      <input
                        type="checkbox"
                        checked={s.mechanical_tests.includes(param.key)}
                        onChange={() => toggleTest(s.localId, 'mechanical_tests', param.key)}
                        className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                    </td>
                  ))}
                </tr>
              ))}

              <tr className="bg-emerald-50/70">
                <td colSpan={3 + samples.length} className="py-2 px-3 text-[11px] font-bold uppercase text-emerald-900">
                  Chemical Parameters (IS 4032:1985, RA 2019)
                </td>
              </tr>
              {CHEMICAL_TEST_OPTIONS.map((param) => (
                <tr key={param.key} className="hover:bg-slate-50/70">
                  <td className="py-2 px-3 font-medium text-slate-900">{param.label}</td>
                  <td className="py-2 px-3 font-mono text-slate-600">{param.unit}</td>
                  <td className="py-2 px-3 text-[11px] text-slate-500">{param.method}</td>
                  {samples.map((s) => (
                    <td key={s.localId} className="py-2 px-3 text-center">
                      <input
                        type="checkbox"
                        checked={s.chemical_tests.includes(param.key)}
                        onChange={() => toggleTest(s.localId, 'chemical_tests', param.key)}
                        className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Additional Customer Requirements */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs space-y-4">
        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
          Additional Customer Requirements &amp; Acknowledgement
        </h4>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[
            {
              label: 'Test Witness Request',
              value: testWitnessRequired,
              setter: setTestWitnessRequired,
            },
            {
              label: 'Remnant Sample to Be Returned',
              value: remnantReturnRequired,
              setter: setRemnantReturnRequired,
            },
            {
              label: 'Statement of Conformity in Test Report',
              value: conformityRequired,
              setter: setConformityRequired,
            },
          ].map((item) => (
            <div key={item.label} className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 space-y-2">
              <div className="text-xs font-bold text-slate-800">{item.label}</div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => item.setter(true)}
                  className={`py-1.5 px-3 rounded-lg text-xs font-semibold border ${
                    item.value
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-white text-slate-600 border-slate-300'
                  }`}
                >
                  Required
                </button>
                <button
                  type="button"
                  onClick={() => item.setter(false)}
                  className={`py-1.5 px-3 rounded-lg text-xs font-semibold border ${
                    !item.value
                      ? 'bg-slate-800 text-white border-slate-800'
                      : 'bg-white text-slate-600 border-slate-300'
                  }`}
                >
                  Not Required
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Customer / Requester Acknowledgement (Name or Reference)
            </label>
            <input
              type="text"
              value={customerAck}
              onChange={(e) => setCustomerAck(e.target.value)}
              placeholder="Typed acknowledgement / email reference (if received)"
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Acknowledgement Date</label>
            <input
              type="date"
              value={customerAckDate}
              onChange={(e) => setCustomerAckDate(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
            />
          </div>
        </div>
      </div>

      {/* Submit */}
      <div className="flex items-center justify-end gap-3">
        <button
          type="submit"
          disabled={submitting}
          className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm disabled:opacity-50 transition-colors"
        >
          {submitting ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          <span>{submitting ? 'Submitting Request...' : 'Submit Test Request'}</span>
        </button>
      </div>
    </form>
  );
};

