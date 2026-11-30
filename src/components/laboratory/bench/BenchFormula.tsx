'use client';

import React from 'react';

interface FractionFormulaProps {
  prefix: React.ReactNode;
  numerator: React.ReactNode;
  denominator: React.ReactNode;
}

export const FractionFormula: React.FC<FractionFormulaProps> = ({
  prefix,
  numerator,
  denominator,
}) => (
  <div className="inline-flex items-center gap-1.5 text-[11px] text-slate-700 bg-slate-50 border border-slate-200 rounded px-2.5 py-1">
    <span className="font-semibold text-slate-800 whitespace-nowrap">{prefix} =</span>
    <span className="inline-flex flex-col items-center leading-tight">
      <span className="border-b border-slate-400 px-1 pb-0.5 text-center whitespace-nowrap">
        {numerator}
      </span>
      <span className="px-1 pt-0.5 text-center whitespace-nowrap">{denominator}</span>
    </span>
  </div>
);

export const InlineFormula: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="inline-flex items-center text-[11px] text-slate-700 bg-slate-50 border border-slate-200 rounded px-2.5 py-1">
    {children}
  </div>
);

