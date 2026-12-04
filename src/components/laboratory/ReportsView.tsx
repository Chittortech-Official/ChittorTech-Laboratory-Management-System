'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  CalendarDays,
  Check,
  CheckCircle2,
  Database,
  Download,
  Edit3,
  FileSpreadsheet,
  FileText,
  Filter,
  Layers,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { LaboratoryRecord } from '@/types';
import { PLANT_CATEGORIES } from '@/lib/laboratory/constants';
import {
  buildExcelFilename,
  exportToCsv,
  exportToExcel,
  formatDateDDMMYYYY,
  generateLaboratoryPdf,
} from '@/lib/laboratory/exportService';

interface ReportsViewProps {
  userId: string;
  userName?: string;
  userEmail?: string;
  plantName?: string;
}

type WizardStepId = 'year' | 'month' | 'period' | 'category' | 'format' | 'review';
type PeriodMode = 'entire_month' | 'specific_date' | 'custom_range';
type CategoryMode = 'all' | 'single' | 'multiple';
type ReportFormat = 'pdf' | 'xlsx' | 'csv';

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const GENERATION_STAGES = [
  'Retrieving authorized laboratory records',
  'Preparing report data',
  'Formatting report',
  'Generating file',
];

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getMonthBounds(year: number, monthIndex: number): { start: string; end: string } {
  const mStr = String(monthIndex + 1).padStart(2, '0');
  const lastDay = new Date(year, monthIndex + 1, 0).getDate();
  return {
    start: `${year}-${mStr}-01`,
    end: `${year}-${mStr}-${String(lastDay).padStart(2, '0')}`,
  };
}

export const ReportsView: React.FC<ReportsViewProps> = ({
  userId,
  userName = 'QA Chemist',
  userEmail = 'chemist@plant.chittortech.in',
  plantName = 'ChittorTech Materials QA Laboratory',
}) => {
  const now = useMemo(() => new Date(), []);
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth(); // 0-11

  // Authorized records fetched from database (scoped by server session RBAC)
  const [allRecords, setAllRecords] = useState<LaboratoryRecord[]>([]);
  const [loadingRecords, setLoadingRecords] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Wizard step & animation direction
  const [step, setStep] = useState<WizardStepId>('year');
  const [direction, setDirection] = useState<'forward' | 'backward'>('forward');

  // Step 1: Year
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);

  // Step 2: Month ('ALL' = Entire Year, or 0..11)
  const [selectedMonth, setSelectedMonth] = useState<number | 'ALL'>(currentMonth);

  // Step 3: Period (skipped when selectedMonth === 'ALL')
  const [periodMode, setPeriodMode] = useState<PeriodMode>('entire_month');
  const [specificDate, setSpecificDate] = useState<string>(() => getTodayIso());
  const [rangeStart, setRangeStart] = useState<string>(() => getMonthBounds(currentYear, currentMonth).start);
  const [rangeEnd, setRangeEnd] = useState<string>(() => getTodayIso());

  // Step 4: Category
  const [categoryMode, setCategoryMode] = useState<CategoryMode>('all');
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [categorySearch, setCategorySearch] = useState<string>('');

  // Step 5: Format
  const [reportFormat, setReportFormat] = useState<ReportFormat>('pdf');

  // Generation & Confirmation State
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [stageIndex, setStageIndex] = useState<number>(0);
  const [genError, setGenError] = useState<string | null>(null);
  const [generatedSuccess, setGeneratedSuccess] = useState<boolean>(false);

  const stepCardRef = useRef<HTMLDivElement>(null);
  const progressFillRef = useRef<HTMLDivElement>(null);
  const successCheckRef = useRef<HTMLDivElement>(null);

  const fetchAuthorizedRecords = useCallback(async () => {
    setLoadingRecords(true);
    setLoadError(null);
    try {
      const res = await fetch(`/api/records?userId=${encodeURIComponent(userId)}&exportAll=true`, {
        cache: 'no-store',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setAllRecords([]);
        setLoadError(data.error || 'Unable to retrieve authorized laboratory records.');
        return;
      }
      if (data.truncated) {
        setAllRecords([]);
        setLoadError('Dataset exceeds the 50,000-row export safety limit. Please select a smaller date range before generating a report.');
        return;
      }
      setAllRecords(Array.isArray(data.records) ? data.records : []);
    } catch (err: any) {
      setAllRecords([]);
      setLoadError(err?.message || 'Network error retrieving laboratory records.');
    } finally {
      setLoadingRecords(false);
    }
  }, [userId]);

  useEffect(() => {
    fetchAuthorizedRecords();
  }, [fetchAuthorizedRecords]);

  // Keep date inputs aligned when year/month changes
  useEffect(() => {
    if (selectedMonth === 'ALL') return;
    const bounds = getMonthBounds(selectedYear, selectedMonth);
    setSpecificDate((prev) => (prev >= bounds.start && prev <= bounds.end ? prev : bounds.start));
    setRangeStart((prev) => (prev >= bounds.start && prev <= bounds.end ? prev : bounds.start));
    setRangeEnd((prev) => (prev >= bounds.start && prev <= bounds.end ? prev : bounds.end));
  }, [selectedYear, selectedMonth]);

  // Dynamic available years from actual DB records (+ currentYear)
  const availableYears = useMemo(() => {
    const counts = new Map<number, number>();
    counts.set(currentYear, 0);
    for (const r of allRecords) {
      const y = Number(String(r.test_date || '').slice(0, 4));
      if (Number.isFinite(y) && y >= 2000 && y <= 2100) {
        counts.set(y, (counts.get(y) || 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[0] - a[0])
      .map(([year, count]) => ({ year, count }));
  }, [allRecords, currentYear]);

  // Record counts per month for selectedYear
  const monthCounts = useMemo(() => {
    const arr = new Array<number>(12).fill(0);
    const prefix = `${selectedYear}-`;
    for (const r of allRecords) {
      const dt = String(r.test_date || '');
      if (!dt.startsWith(prefix)) continue;
      const m = Number(dt.slice(5, 7)) - 1;
      if (m >= 0 && m < 12) arr[m] += 1;
    }
    return arr;
  }, [allRecords, selectedYear]);

  const yearTotalCount = useMemo(
    () => monthCounts.reduce((sum, c) => sum + c, 0),
    [monthCounts]
  );

  // Dynamic categories from PLANT_CATEGORIES + actual DB records
  const availableCategories = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of PLANT_CATEGORIES) {
      map.set(c, 0);
    }
    for (const r of allRecords) {
      const cat = String(r.category || '').trim();
      if (cat) map.set(cat, (map.get(cat) || 0) + 1);
    }
    return Array.from(map.entries()).map(([name, totalCount]) => ({ name, totalCount }));
  }, [allRecords]);

  const filteredCategories = useMemo(() => {
    const q = categorySearch.trim().toLowerCase();
    if (!q) return availableCategories;
    return availableCategories.filter((c) => c.name.toLowerCase().includes(q));
  }, [availableCategories, categorySearch]);

  // Active wizard steps (skip 'period' if Entire Year is selected)
  const activeSteps = useMemo<{ id: WizardStepId; label: string }[]>(() => {
    const list: { id: WizardStepId; label: string }[] = [
      { id: 'year', label: 'Year' },
      { id: 'month', label: 'Month' },
    ];
    if (selectedMonth !== 'ALL') {
      list.push({ id: 'period', label: 'Period' });
    }
    list.push(
      { id: 'category', label: 'Category' },
      { id: 'format', label: 'Format' },
      { id: 'review', label: 'Review' }
    );
    return list;
  }, [selectedMonth]);

  const currentStepIdx = Math.max(
    0,
    activeSteps.findIndex((s) => s.id === step)
  );

  // Matching records computed from authorized DB records
  const matchingRecords = useMemo(() => {
    return allRecords.filter((r) => {
      const dt = String(r.test_date || '');
      if (!dt.startsWith(`${selectedYear}-`)) return false;

      if (selectedMonth !== 'ALL') {
        const bounds = getMonthBounds(selectedYear, selectedMonth);
        if (periodMode === 'entire_month') {
          if (dt < bounds.start || dt > bounds.end) return false;
        } else if (periodMode === 'specific_date') {
          if (dt !== specificDate) return false;
        } else {
          const s = rangeStart <= rangeEnd ? rangeStart : rangeEnd;
          const e = rangeStart <= rangeEnd ? rangeEnd : rangeStart;
          if (dt < s || dt > e) return false;
        }
      }

      if (categoryMode !== 'all' && selectedCategories.length > 0) {
        if (!selectedCategories.includes(String(r.category || '').trim())) return false;
      } else if (categoryMode !== 'all' && selectedCategories.length === 0) {
        return false;
      }

      return true;
    });
  }, [
    allRecords,
    categoryMode,
    periodMode,
    rangeEnd,
    rangeStart,
    selectedCategories,
    selectedMonth,
    selectedYear,
    specificDate,
  ]);

  // GSAP step transition animation (220ms)
  useEffect(() => {
    if (!stepCardRef.current) return;
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    const xFrom = direction === 'forward' ? 24 : -24;
    gsap.fromTo(
      stepCardRef.current,
      { opacity: 0, x: xFrom },
      { opacity: 1, x: 0, duration: 0.25, ease: 'power2.out' }
    );
  }, [step, direction, generatedSuccess]);

  // GSAP animated progress bar
  useEffect(() => {
    if (!progressFillRef.current) return;
    const pct = ((currentStepIdx + 1) / activeSteps.length) * 100;
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      progressFillRef.current.style.width = `${pct}%`;
      return;
    }
    gsap.to(progressFillRef.current, {
      width: `${pct}%`,
      duration: 0.28,
      ease: 'power2.out',
    });
  }, [activeSteps.length, currentStepIdx]);

  // GSAP animated green checkmark on success
  useEffect(() => {
    if (!generatedSuccess || !successCheckRef.current) return;
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    gsap.fromTo(
      successCheckRef.current,
      { scale: 0.5, opacity: 0 },
      { scale: 1, opacity: 1, duration: 0.35, ease: 'back.out(1.7)' }
    );
  }, [generatedSuccess]);

  const goToStep = (target: WizardStepId, dir: 'forward' | 'backward' = 'forward') => {
    setGenError(null);
    setDirection(dir);
    setStep(target);
  };

  const goNext = () => {
    const next = activeSteps[currentStepIdx + 1];
    if (next) goToStep(next.id, 'forward');
  };

  const goBack = () => {
    const prev = activeSteps[currentStepIdx - 1];
    if (prev) goToStep(prev.id, 'backward');
  };

  const handleStartOver = () => {
    setDirection('backward');
    setSelectedYear(currentYear);
    setSelectedMonth(currentMonth);
    setPeriodMode('entire_month');
    setCategoryMode('all');
    setSelectedCategories([]);
    setCategorySearch('');
    setReportFormat('pdf');
    setGenError(null);
    setGeneratedSuccess(false);
    setStep('year');
  };

  const canProceedCurrentStep = (): boolean => {
    if (step === 'period') {
      if (periodMode === 'specific_date') return Boolean(specificDate);
      if (periodMode === 'custom_range') return Boolean(rangeStart && rangeEnd);
    }
    if (step === 'category' && categoryMode !== 'all') {
      return selectedCategories.length > 0;
    }
    return true;
  };

  const getPeriodLabel = (): string => {
    if (selectedMonth === 'ALL') return `Entire Year ${selectedYear}`;
    if (periodMode === 'entire_month') return `${MONTH_NAMES[selectedMonth]} ${selectedYear}`;
    if (periodMode === 'specific_date') return `Date: ${formatDateDDMMYYYY(specificDate)}`;
    const s = rangeStart <= rangeEnd ? rangeStart : rangeEnd;
    const e = rangeStart <= rangeEnd ? rangeEnd : rangeStart;
    return `${formatDateDDMMYYYY(s)} to ${formatDateDDMMYYYY(e)}`;
  };

  const getCategoryLabel = (): string => {
    if (categoryMode === 'all') return 'All Categories';
    if (selectedCategories.length === 1) return selectedCategories[0];
    return `${selectedCategories.length} Categories (${selectedCategories.join(', ')})`;
  };

  const handleGenerateAndDownload = async () => {
    if (isGenerating || matchingRecords.length === 0) return;
    setIsGenerating(true);
    setGenError(null);
    setStageIndex(0);

    try {
      // Stage 1: Re-verify authorized records from server API before generating file
      let freshUrl = `/api/records?userId=${encodeURIComponent(userId)}&exportAll=true`;
      if (selectedMonth === 'ALL') {
        freshUrl += `&startDate=${selectedYear}-01-01&endDate=${selectedYear}-12-31`;
      } else if (periodMode === 'entire_month') {
        freshUrl += `&month=${selectedYear}-${String(selectedMonth + 1).padStart(2, '0')}`;
      } else if (periodMode === 'specific_date') {
        freshUrl += `&startDate=${specificDate}&endDate=${specificDate}`;
      } else {
        const s = rangeStart <= rangeEnd ? rangeStart : rangeEnd;
        const e = rangeStart <= rangeEnd ? rangeEnd : rangeStart;
        freshUrl += `&startDate=${s}&endDate=${e}`;
      }
      if (categoryMode === 'single' && selectedCategories.length === 1) {
        freshUrl += `&category=${encodeURIComponent(selectedCategories[0])}`;
      }

      const res = await fetch(freshUrl, { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to retrieve authorized laboratory records.');
      }
      if (data.truncated) {
        throw new Error(
          'The requested dataset exceeds the 50,000-row export safety limit. Please select a smaller date range to export complete data.'
        );
      }

      let verifiedRecords: LaboratoryRecord[] = Array.isArray(data.records) ? data.records : [];
      if (categoryMode === 'multiple' && selectedCategories.length > 0) {
        verifiedRecords = verifiedRecords.filter((r) =>
          selectedCategories.includes(String(r.category || '').trim())
        );
      }

      if (verifiedRecords.length === 0) {
        throw new Error('No authorized laboratory records match your selected criteria.');
      }

      // Stage 2: Preparing report data
      setStageIndex(1);
      await new Promise((r) => setTimeout(r, 140));

      // Stage 3: Formatting report
      setStageIndex(2);
      await new Promise((r) => setTimeout(r, 140));

      // Stage 4: Generating file & triggering download
      setStageIndex(3);
      const periodLabel = getPeriodLabel();
      const categoryLabel = getCategoryLabel();

      if (reportFormat === 'pdf') {
        generateLaboratoryPdf(verifiedRecords, {
          reportingPeriod: periodLabel,
          category: categoryLabel,
          userName,
          userEmail,
          plantName,
        });
      } else if (reportFormat === 'xlsx') {
        const reportDate =
          selectedMonth !== 'ALL' && periodMode === 'specific_date'
            ? specificDate
            : verifiedRecords[0]?.test_date || new Date();
        const filename = buildExcelFilename(userName, reportDate);
        exportToExcel(verifiedRecords, filename);
      } else {
        const filename = `ChittorTech_QA_Report_${periodLabel.replace(/[^a-zA-Z0-9]/g, '_')}`;
        exportToCsv(verifiedRecords, filename);
      }

      setGeneratedSuccess(true);
    } catch (err: any) {
      setGenError(err?.message || 'Report generation failed. Please try again.');
    } finally {
      setIsGenerating(false);
    }
  };

  const monthBounds =
    selectedMonth !== 'ALL' ? getMonthBounds(selectedYear, selectedMonth) : null;

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      {/* Compact Header & Progress Strip */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-200 text-blue-600 flex items-center justify-center shrink-0">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                Reports &amp; Compliance Downloads
              </h2>
              <p className="text-xs text-slate-500">
                Guided step-by-step laboratory report generator &bull; {plantName}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={fetchAuthorizedRecords}
              disabled={loadingRecords || isGenerating}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 disabled:opacity-50"
              title="Refresh record counts from database"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingRecords ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={handleStartOver}
              disabled={isGenerating}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Start Over
            </button>
          </div>
        </div>

        {/* Stepper Progress Indicator */}
        {!generatedSuccess && (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-1 overflow-x-auto pb-1">
              {activeSteps.map((s, idx) => {
                const isDone = idx < currentStepIdx;
                const isCurrent = idx === currentStepIdx;
                return (
                  <button
                    key={s.id}
                    type="button"
                    disabled={idx > currentStepIdx || isGenerating}
                    onClick={() => idx < currentStepIdx && goToStep(s.id, 'backward')}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${isCurrent
                        ? 'bg-blue-600 text-white'
                        : isDone
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 cursor-pointer'
                          : 'bg-slate-100 text-slate-400 cursor-default'
                      }`}
                  >
                    <span
                      className={`w-4 h-4 rounded-full text-[10px] font-bold flex items-center justify-center ${isCurrent
                          ? 'bg-white text-blue-600'
                          : isDone
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-200 text-slate-500'
                        }`}
                    >
                      {isDone ? <Check className="w-2.5 h-2.5" /> : idx + 1}
                    </span>
                    <span>{s.label}</span>
                  </button>
                );
              })}
            </div>
            <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
              <div
                ref={progressFillRef}
                className="h-full rounded-full bg-blue-600"
                style={{ width: `${((currentStepIdx + 1) / activeSteps.length) * 100}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {loadError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
          <span>{loadError}</span>
        </div>
      )}

      {/* Wizard Card */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-5 sm:p-7 min-h-[340px] flex flex-col justify-between">
        {isGenerating ? (
          <div className="my-auto py-8 flex flex-col items-center text-center space-y-5">
            <div className="w-12 h-12 rounded-2xl bg-blue-50 border border-blue-200 text-blue-600 flex items-center justify-center">
              <Loader2 className="w-6 h-6 animate-spin" />
            </div>
            <div className="space-y-1">
              <h3 className="text-base font-bold text-slate-900">Generating Laboratory Report</h3>
              <p className="text-xs text-slate-500">
                Please wait while your authorized data is compiled...
              </p>
            </div>
            <div className="w-full max-w-sm space-y-2 text-left">
              {GENERATION_STAGES.map((label, idx) => {
                const done = idx < stageIndex;
                const active = idx === stageIndex;
                return (
                  <div
                    key={label}
                    className={`flex items-center gap-2.5 px-3 py-2 rounded-lg border text-xs font-medium ${done
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : active
                          ? 'bg-blue-50 border-blue-200 text-blue-800'
                          : 'bg-slate-50 border-slate-200 text-slate-400'
                      }`}
                  >
                    {done ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : active ? (
                      <Loader2 className="w-4 h-4 text-blue-600 animate-spin shrink-0" />
                    ) : (
                      <span className="w-4 h-4 rounded-full border border-slate-300 shrink-0" />
                    )}
                    <span>{label}</span>
                  </div>
                );
              })}
            </div>
          </div>
        ) : generatedSuccess ? (
          <div className="my-auto py-8 flex flex-col items-center text-center space-y-4">
            <div
              ref={successCheckRef}
              className="w-16 h-16 rounded-full bg-emerald-100 border-2 border-emerald-500 text-emerald-600 flex items-center justify-center"
            >
              <CheckCircle2 className="w-9 h-9" />
            </div>
            <div className="space-y-1">
              <h3 className="text-lg font-bold text-slate-900">Report Generated Successfully</h3>
              <p className="text-xs sm:text-sm text-slate-600">
                Your laboratory report has been successfully generated.
              </p>
              <p className="text-xs text-slate-500 font-mono pt-1">
                {getPeriodLabel()} &bull; {getCategoryLabel()} &bull; {reportFormat.toUpperCase()} ({matchingRecords.length} records)
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
              <button
                type="button"
                onClick={handleStartOver}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-xs font-semibold text-white"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Generate Another Report
              </button>
              <button
                type="button"
                onClick={() => setGeneratedSuccess(false)}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
              >
                Close
              </button>
            </div>
          </div>
        ) : (
          <>
            <div ref={stepCardRef} className="space-y-5">
              {/* STEP 1: YEAR */}
              {step === 'year' && (
                <div className="space-y-4">
                  <div className="space-y-1">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-blue-600">
                      Step 1 of {activeSteps.length}
                    </span>
                    <h3 className="text-lg font-bold text-slate-900">
                      Which year would you like to generate a report for?
                    </h3>
                    <p className="text-xs text-slate-500">
                      Available years are derived directly from your authorized laboratory records.
                    </p>
                  </div>

                  {loadingRecords ? (
                    <div className="py-10 text-center text-xs text-slate-500">
                      <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-blue-600" />
                      Loading available reporting years...
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      {availableYears.map(({ year, count }) => {
                        const isSelected = selectedYear === year;
                        const isCurrent = year === currentYear;
                        return (
                          <button
                            key={year}
                            type="button"
                            onClick={() => {
                              setSelectedYear(year);
                              goToStep('month', 'forward');
                            }}
                            className={`p-4 rounded-xl border text-left transition-all ${isSelected
                                ? 'border-blue-600 bg-blue-50/70 ring-1 ring-blue-500'
                                : 'border-slate-200 bg-white hover:border-blue-300 hover:bg-slate-50'
                              }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-lg font-bold text-slate-900 font-mono">{year}</span>
                              {isCurrent && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-blue-600 text-white">
                                  Current
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-slate-500 mt-1">
                              {count} {count === 1 ? 'record' : 'records'}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* STEP 2: MONTH */}
              {step === 'month' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-blue-600">
                        Step 2 of {activeSteps.length}
                      </span>
                      <h3 className="text-lg font-bold text-slate-900">
                        Which month would you like to generate a report for?
                      </h3>
                      <p className="text-xs text-slate-500">
                        Year {selectedYear} &bull; Months with saved laboratory records are highlighted.
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setSelectedMonth('ALL');
                        goToStep('category', 'forward');
                      }}
                      className={`px-3.5 py-2 rounded-xl border text-xs font-bold transition-colors ${selectedMonth === 'ALL'
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-slate-300 bg-slate-50 hover:bg-blue-50 hover:border-blue-400 text-slate-800'
                        }`}
                    >
                      Entire Year {selectedYear} ({yearTotalCount} records)
                    </button>
                  </div>

                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
                    {SHORT_MONTHS.map((label, mIdx) => {
                      const count = monthCounts[mIdx];
                      const hasData = count > 0;
                      const isSelected = selectedMonth === mIdx;
                      const isCurrent = selectedYear === currentYear && mIdx === currentMonth;

                      return (
                        <button
                          key={label}
                          type="button"
                          onClick={() => {
                            setSelectedMonth(mIdx);
                            goToStep('period', 'forward');
                          }}
                          className={`p-3 rounded-xl border text-left transition-all ${isSelected
                              ? 'border-blue-600 bg-blue-50 ring-1 ring-blue-500'
                              : hasData
                                ? 'border-emerald-200 bg-emerald-50/40 hover:border-blue-400'
                                : 'border-slate-200 bg-slate-50/50 text-slate-500 hover:border-slate-300'
                            }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-sm font-bold text-slate-900">{label}</span>
                            {isCurrent && (
                              <span className="w-2 h-2 rounded-full bg-blue-600" title="Current Month" />
                            )}
                          </div>
                          <div
                            className={`text-[11px] mt-1 font-medium ${hasData ? 'text-emerald-700' : 'text-slate-400'
                              }`}
                          >
                            {hasData ? `${count} ${count === 1 ? 'record' : 'records'}` : 'No records'}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* STEP 3: PERIOD */}
              {step === 'period' && selectedMonth !== 'ALL' && monthBounds && (
                <div className="space-y-4">
                  <div className="space-y-1">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-blue-600">
                      Step {currentStepIdx + 1} of {activeSteps.length}
                    </span>
                    <h3 className="text-lg font-bold text-slate-900">
                      Which dates would you like to include in your report?
                    </h3>
                    <p className="text-xs text-slate-500">
                      Selected Month: <strong>{MONTH_NAMES[selectedMonth]} {selectedYear}</strong>
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {[
                      {
                        id: 'entire_month' as PeriodMode,
                        title: 'Entire Selected Month',
                        desc: `${formatDateDDMMYYYY(monthBounds.start)} – ${formatDateDDMMYYYY(monthBounds.end)}`,
                        icon: <Calendar className="w-4 h-4" />,
                      },
                      {
                        id: 'specific_date' as PeriodMode,
                        title: 'Specific Date',
                        desc: 'Single testing date only',
                        icon: <CalendarDays className="w-4 h-4" />,
                      },
                      {
                        id: 'custom_range' as PeriodMode,
                        title: 'Custom Date Range',
                        desc: 'Select From and To dates',
                        icon: <Filter className="w-4 h-4" />,
                      },
                    ].map((opt) => {
                      const active = periodMode === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setPeriodMode(opt.id)}
                          className={`p-3.5 rounded-xl border text-left transition-all space-y-1 ${active
                              ? 'border-blue-600 bg-blue-50/70 ring-1 ring-blue-500'
                              : 'border-slate-200 bg-white hover:border-blue-300'
                            }`}
                        >
                          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                            <span className={active ? 'text-blue-600' : 'text-slate-500'}>{opt.icon}</span>
                            <span>{opt.title}</span>
                          </div>
                          <p className="text-[11px] text-slate-500">{opt.desc}</p>
                        </button>
                      );
                    })}
                  </div>

                  {periodMode === 'specific_date' && (
                    <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 flex flex-wrap items-center gap-3">
                      <label className="text-xs font-semibold text-slate-700">Select Testing Date:</label>
                      <input
                        type="date"
                        min={monthBounds.start}
                        max={monthBounds.end}
                        value={specificDate}
                        onChange={(e) => setSpecificDate(e.target.value)}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-mono text-slate-900"
                      />
                    </div>
                  )}

                  {periodMode === 'custom_range' && (
                    <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 flex flex-wrap items-center gap-4">
                      <div className="flex items-center gap-2">
                        <label className="text-xs font-semibold text-slate-700">From:</label>
                        <input
                          type="date"
                          min={monthBounds.start}
                          max={monthBounds.end}
                          value={rangeStart}
                          onChange={(e) => setRangeStart(e.target.value)}
                          className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-mono text-slate-900"
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <label className="text-xs font-semibold text-slate-700">To:</label>
                        <input
                          type="date"
                          min={monthBounds.start}
                          max={monthBounds.end}
                          value={rangeEnd}
                          onChange={(e) => setRangeEnd(e.target.value)}
                          className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-mono text-slate-900"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* STEP 4: CATEGORY */}
              {step === 'category' && (
                <div className="space-y-4">
                  <div className="space-y-1">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-blue-600">
                      Step {currentStepIdx + 1} of {activeSteps.length}
                    </span>
                    <h3 className="text-lg font-bold text-slate-900">
                      Which laboratory categories would you like to include?
                    </h3>
                    <p className="text-xs text-slate-500">
                      Include all plant categories or narrow down to specific testing streams.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {[
                      { id: 'all' as CategoryMode, title: 'All Categories', desc: 'Include every category' },
                      { id: 'single' as CategoryMode, title: 'Single Category', desc: 'Choose one category' },
                      { id: 'multiple' as CategoryMode, title: 'Multiple Categories', desc: 'Select two or more' },
                    ].map((opt) => {
                      const active = categoryMode === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setCategoryMode(opt.id);
                            if (opt.id === 'all') setSelectedCategories([]);
                            if (opt.id === 'single' && selectedCategories.length > 1) {
                              setSelectedCategories([selectedCategories[0]]);
                            }
                          }}
                          className={`p-3 rounded-xl border text-left transition-all ${active
                              ? 'border-blue-600 bg-blue-50/70 ring-1 ring-blue-500'
                              : 'border-slate-200 bg-white hover:border-blue-300'
                            }`}
                        >
                          <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                            <Layers className="w-3.5 h-3.5 text-blue-600" />
                            <span>{opt.title}</span>
                          </div>
                          <p className="text-[11px] text-slate-500 mt-0.5">{opt.desc}</p>
                        </button>
                      );
                    })}
                  </div>

                  {categoryMode !== 'all' && (
                    <div className="space-y-2.5 p-3 rounded-xl border border-slate-200 bg-slate-50/60">
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={categorySearch}
                          onChange={(e) => setCategorySearch(e.target.value)}
                          placeholder="Search categories..."
                          className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:ring-1 focus:ring-blue-500"
                        />
                      </div>

                      <div className="max-h-44 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 pr-1">
                        {filteredCategories.map(({ name, totalCount }) => {
                          const checked = selectedCategories.includes(name);
                          return (
                            <button
                              key={name}
                              type="button"
                              onClick={() => {
                                if (categoryMode === 'single') {
                                  setSelectedCategories([name]);
                                } else {
                                  setSelectedCategories((prev) =>
                                    prev.includes(name) ? prev.filter((x) => x !== name) : [...prev, name]
                                  );
                                }
                              }}
                              className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-left text-xs transition-colors ${checked
                                  ? 'border-blue-600 bg-blue-50 text-blue-900 font-semibold'
                                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                                }`}
                            >
                              <span className="truncate">{name}</span>
                              <span className="text-[10px] font-mono text-slate-500 shrink-0">
                                {totalCount}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* STEP 5: FORMAT */}
              {step === 'format' && (
                <div className="space-y-4">
                  <div className="space-y-1">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-blue-600">
                      Step {currentStepIdx + 1} of {activeSteps.length}
                    </span>
                    <h3 className="text-lg font-bold text-slate-900">
                      How would you like to download your report?
                    </h3>
                    <p className="text-xs text-slate-500">
                      Choose the export format suited for compliance review, analysis, or ERP import.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {[
                      {
                        id: 'pdf' as ReportFormat,
                        title: 'Professional PDF Report (.pdf)',
                        desc: 'For documentation, official reporting, printing, and laboratory review.',
                        icon: <FileText className="w-5 h-5 text-blue-600" />,
                        badge: 'A4 Detailed',
                      },
                      {
                        id: 'xlsx' as ReportFormat,
                        title: 'Microsoft Excel Workbook (.xlsx)',
                        desc: 'For detailed analysis, calculations, and data management.',
                        icon: <FileSpreadsheet className="w-5 h-5 text-emerald-600" />,
                        badge: 'Formatted',
                      },
                      {
                        id: 'csv' as ReportFormat,
                        title: 'Raw Data Export (.csv)',
                        desc: 'For ERP integration and external data processing.',
                        icon: <Database className="w-5 h-5 text-slate-600" />,
                        badge: 'UTF-8',
                      },
                    ].map((fmt) => {
                      const active = reportFormat === fmt.id;
                      return (
                        <button
                          key={fmt.id}
                          type="button"
                          onClick={() => {
                            setReportFormat(fmt.id);
                            goToStep('review', 'forward');
                          }}
                          className={`p-4 rounded-xl border text-left transition-all space-y-2 ${active
                              ? 'border-blue-600 bg-blue-50/70 ring-1 ring-blue-500'
                              : 'border-slate-200 bg-white hover:border-blue-300 hover:bg-slate-50'
                            }`}
                        >
                          <div className="flex items-center justify-between">
                            {fmt.icon}
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-600">
                              {fmt.badge}
                            </span>
                          </div>
                          <div className="text-xs sm:text-sm font-bold text-slate-900">{fmt.title}</div>
                          <p className="text-[11px] text-slate-500 leading-relaxed">{fmt.desc}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* STEP 6: REVIEW & GENERATE */}
              {step === 'review' && (
                <div className="space-y-4">
                  <div className="space-y-1">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-blue-600">
                      Step {currentStepIdx + 1} of {activeSteps.length}
                    </span>
                    <h3 className="text-lg font-bold text-slate-900">Review &amp; Generate Report</h3>
                    <p className="text-xs text-slate-500">
                      Confirm your selections below before downloading the report.
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div>
                      <span className="text-slate-500 block text-[11px]">Reporting Year</span>
                      <strong className="text-slate-900 font-mono">{selectedYear}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[11px]">Selected Month</span>
                      <strong className="text-slate-900">
                        {selectedMonth === 'ALL' ? `Entire Year (${selectedYear})` : MONTH_NAMES[selectedMonth]}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[11px]">Date / Date Range</span>
                      <strong className="text-slate-900">{getPeriodLabel()}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[11px]">Laboratory Categories</span>
                      <strong className="text-slate-900">{getCategoryLabel()}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[11px]">Report Format</span>
                      <strong className="text-slate-900 uppercase">
                        {reportFormat === 'pdf'
                          ? 'Professional PDF Report (.pdf)'
                          : reportFormat === 'xlsx'
                            ? 'Microsoft Excel Workbook (.xlsx)'
                            : 'Raw Data Export (.csv)'}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[11px]">Total Matching Records</span>
                      <strong
                        className={`font-mono ${matchingRecords.length > 0 ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                      >
                        {matchingRecords.length} {matchingRecords.length === 1 ? 'record' : 'records'}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[11px]">Plant Name</span>
                      <strong className="text-slate-900">{plantName}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[11px]">Report Generation Date</span>
                      <strong className="text-slate-900 font-mono">{formatDateDDMMYYYY(new Date())}</strong>
                    </div>
                  </div>

                  {matchingRecords.length === 0 && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <span>
                        No authorized laboratory records match the selected period and categories. Click{' '}
                        <strong>Edit Selection</strong> to adjust your filters.
                      </span>
                    </div>
                  )}

                  {genError && (
                    <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                      <span>{genError}</span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Wizard Footer Navigation */}
            <div className="pt-6 mt-6 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                disabled={currentStepIdx === 0}
                onClick={goBack}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back
              </button>

              {step === 'review' ? (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => goToStep('year', 'backward')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Edit Selection
                  </button>
                  <button
                    type="button"
                    disabled={matchingRecords.length === 0 || isGenerating}
                    onClick={handleGenerateAndDownload}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-xs font-semibold text-white shadow-2xs disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Generate &amp; Download Report
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={!canProceedCurrentStep()}
                  onClick={goNext}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-xs font-semibold text-white disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <span>Continue</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </>
        )}
      </div>

      {/* Subtle Compliance Footer */}
      <div className="flex items-center gap-2 text-[11px] text-slate-500 px-1">
        <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
        <span>
          Role-scoped database retrieval &bull; Exported files contain only authorized saved laboratory records.
        </span>
      </div>
    </div>
  );
};
