'use client';

import type React from 'react';
import { useCallback, useRef, useState } from 'react';
import type { SectionReviewSummaryItem } from './SectionReviewModal';

const EDITABLE_SELECTOR =
  'input:not([readonly]):not(:disabled):not([type="checkbox"]):not([type="hidden"]), select:not(:disabled)';

export function getEditableInputs(container: HTMLElement | null): HTMLElement[] {
  if (!container) return [];
  return Array.from(container.querySelectorAll<HTMLElement>(EDITABLE_SELECTOR)).filter(
    (el) => el.offsetParent !== null
  );
}

export function focusElementSmooth(el: HTMLElement | null) {
  if (!el) return;
  el.focus();
  el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  if (el instanceof HTMLInputElement && el.type !== 'date' && el.type !== 'datetime-local') {
    try {
      el.select();
    } catch {}
  }
}

export interface PendingSectionReview {
  sectionId: string;
  sectionTitle: string;
  summaryItems: SectionReviewSummaryItem[];
}

export function useBenchKeyboardNav(
  initialReviewedSections?: Record<string, boolean>,
  onReviewedChange?: (next: Record<string, boolean>) => void
) {
  const formRootRef = useRef<HTMLDivElement | null>(null);
  const [reviewedSections, setReviewedSections] = useState<Record<string, boolean>>(
    () => initialReviewedSections || {}
  );
  const [invalidFieldName, setInvalidFieldName] = useState<string | null>(null);
  const [pendingReview, setPendingReview] = useState<PendingSectionReview | null>(null);

  const markSectionDirty = useCallback(
    (sectionId: string) => {
      setInvalidFieldName(null);
      setReviewedSections((prev) => {
        if (!prev[sectionId]) return prev;
        const next = { ...prev, [sectionId]: false };
        onReviewedChange?.(next);
        return next;
      });
    },
    [onReviewedChange]
  );

  const focusFieldByName = useCallback((fieldName: string) => {
    setInvalidFieldName(fieldName);
    const el = formRootRef.current?.querySelector<HTMLElement>(`[data-field="${fieldName}"]`) || null;
    focusElementSmooth(el);
  }, []);

  const focusNextSection = useCallback((currentSectionId: string) => {
    const root = formRootRef.current;
    if (!root) return;
    const sections = Array.from(root.querySelectorAll<HTMLElement>('[data-bench-section]'));
    const curIdx = sections.findIndex((s) => s.dataset.benchSection === currentSectionId);
    for (let i = curIdx + 1; i < sections.length; i++) {
      const inputs = getEditableInputs(sections[i]);
      if (inputs.length > 0) {
        focusElementSmooth(inputs[0]);
        return;
      }
    }
  }, []);

  const handleEnterKey = useCallback(
    (
      e: React.KeyboardEvent<HTMLElement>,
      sectionId: string,
      sectionTitle: string,
      validateSection: () => { valid: boolean; firstInvalidField?: string },
      buildSummary: () => SectionReviewSummaryItem[]
    ) => {
      if (e.key !== 'Enter') return;
      const target = e.target as HTMLElement;
      if (!target || target.tagName === 'BUTTON' || target.tagName === 'TEXTAREA') return;

      e.preventDefault();

      // Shift + Enter -> move backwards across all editable inputs in the form
      if (e.shiftKey) {
        const allInputs = getEditableInputs(formRootRef.current);
        const idx = allInputs.indexOf(target);
        if (idx > 0) {
          focusElementSmooth(allInputs[idx - 1]);
        }
        return;
      }

      // Enter -> move left-to-right within the current section
      const sectionEl = target.closest<HTMLElement>('[data-bench-section]');
      const sectionInputs = getEditableInputs(sectionEl);
      const secIdx = sectionInputs.indexOf(target);

      if (secIdx >= 0 && secIdx < sectionInputs.length - 1) {
        focusElementSmooth(sectionInputs[secIdx + 1]);
        return;
      }

      // Final editable field of this section
      if (reviewedSections[sectionId]) {
        focusNextSection(sectionId);
        return;
      }

      const validation = validateSection();
      if (!validation.valid) {
        if (validation.firstInvalidField) {
          focusFieldByName(validation.firstInvalidField);
        }
        return;
      }

      setInvalidFieldName(null);
      setPendingReview({
        sectionId,
        sectionTitle,
        summaryItems: buildSummary(),
      });
    },
    [focusFieldByName, focusNextSection, reviewedSections]
  );

  const confirmPendingReview = useCallback(() => {
    if (!pendingReview) return;
    const sid = pendingReview.sectionId;
    setReviewedSections((prev) => {
      const next = { ...prev, [sid]: true };
      onReviewedChange?.(next);
      return next;
    });
    setPendingReview(null);
    setTimeout(() => focusNextSection(sid), 40);
  }, [focusNextSection, onReviewedChange, pendingReview]);

  const cancelPendingReview = useCallback(() => {
    if (!pendingReview) return;
    const sid = pendingReview.sectionId;
    setPendingReview(null);
    setTimeout(() => {
      const secEl = formRootRef.current?.querySelector<HTMLElement>(`[data-bench-section="${sid}"]`) || null;
      const inputs = getEditableInputs(secEl);
      if (inputs.length > 0) focusElementSmooth(inputs[0]);
    }, 40);
  }, [pendingReview]);

  return {
    formRootRef,
    reviewedSections,
    invalidFieldName,
    pendingReview,
    markSectionDirty,
    handleEnterKey,
    confirmPendingReview,
    cancelPendingReview,
  };
}
