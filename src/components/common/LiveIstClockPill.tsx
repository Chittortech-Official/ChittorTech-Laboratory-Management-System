'use client';

import React, { useEffect, useState } from 'react';
import { CalendarDays } from 'lucide-react';

interface LiveIstClockPillProps {
  compact?: boolean;
}

interface IstSnapshot {
  weekday: string;
  date: string;
  time: string;
}

function getFormattedIstNow(): IstSnapshot {
  const now = new Date();
  const weekday = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
  }).format(now);

  const day = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
  }).format(now);

  const month = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    month: 'short',
  }).format(now);

  const year = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
  }).format(now);

  const time = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  })
    .format(now)
    .toUpperCase();

  return {
    weekday,
    date: `${day} ${month} ${year}`,
    time,
  };
}

export const LiveIstClockPill: React.FC<LiveIstClockPillProps> = ({ compact = false }) => {
  const [istClock, setIstClock] = useState<IstSnapshot | null>(null);

  useEffect(() => {
    const update = () => setIstClock(getFormattedIstNow());
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, []);

  if (compact) {
    return (
      <div
        className="inline-flex items-center overflow-hidden rounded-lg border border-slate-400 bg-white shadow-2xs"
        title="Indian Standard Time (IST • Asia/Kolkata)"
      >
        <div className="flex items-center gap-1.5 px-2.5 py-1 bg-white text-[10px] font-bold text-slate-700 border-r border-slate-300 whitespace-nowrap">
          <CalendarDays className="h-3 w-3 text-[#2563EB] shrink-0" />
          <span>{istClock ? `${istClock.weekday}, ${istClock.date}` : '-- --- ----'}</span>
        </div>
        <div className="flex items-center gap-1.5 px-2.5 py-1 bg-[#EAF3FF] text-[#1E3A8A] font-mono tabular-nums text-[11px] font-extrabold whitespace-nowrap">
          <span className="relative flex h-1.5 w-1.5 shrink-0">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-75" />
            <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-emerald-600" />
          </span>
          <span className="tracking-wide">{istClock ? istClock.time : '--:--:--'}</span>
          <span className="rounded bg-[#2563EB] px-1 py-0.2 text-[9px] font-sans font-bold text-white uppercase tracking-wider">
            IST
          </span>
        </div>
      </div>
    );
  }

  return (
    <div
      className="inline-flex items-center overflow-hidden rounded-xl border border-slate-400 bg-white shadow-subtle transition-all hover:border-blue-500"
      title="Indian Standard Time (IST • Asia/Kolkata)"
    >
      {/* Left Crisp White Date Segment */}
      <div className="flex items-center gap-2 px-3 py-1.5 bg-white border-r border-slate-300 whitespace-nowrap">
        <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[#EAF3FF] border border-[#BFDBFE] text-[#2563EB] shrink-0">
          <CalendarDays className="h-3.5 w-3.5" />
        </span>
        <div className="flex items-baseline gap-1.5 leading-none">
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#2563EB]">
            {istClock ? istClock.weekday : '---'}
          </span>
          <span className="text-[11px] font-bold text-slate-800">
            {istClock ? istClock.date : '-- --- ----'}
          </span>
        </div>
      </div>

      {/* Right Soft Sapphire-Blue Live Time Segment */}
      <div className="flex items-center gap-2 px-3 py-1.5 bg-gradient-to-r from-[#EAF3FF] via-[#EFF6FF] to-[#E0F2FE] whitespace-nowrap">
        <span className="relative flex h-2 w-2 shrink-0">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-75" />
          <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-600" />
        </span>
        <span className="font-mono tabular-nums text-xs font-extrabold tracking-wider text-[#1E3A8A] leading-none">
          {istClock ? istClock.time : '--:--:--'}
        </span>
        <span className="rounded-md bg-[#2563EB] px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-widest text-white shadow-2xs leading-none">
          IST
        </span>
      </div>
    </div>
  );
};
