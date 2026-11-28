'use client';

import React from 'react';
import {
  ShieldCheck,
  FileCheck2,
  LifeBuoy,
  X,
  Lock,
  CheckCircle2,
  Mail,
  Phone,
  Globe,
  Clock,
  Server,
} from 'lucide-react';

export type FooterDocSection = 'security' | 'compliance' | 'support';

interface PortalPolicyModalProps {
  activeSection: FooterDocSection | null;
  onSelectSection: (section: FooterDocSection) => void;
  onClose: () => void;
}

const SECTION_META: Record<
  FooterDocSection,
  {
    title: string;
    subtitle: string;
    icon: React.ReactNode;
    badge: string;
  }
> = {
  security: {
    title: 'Security Protocol',
    subtitle: 'ChittorTech Industrial QA Infrastructure & Access Controls',
    icon: <ShieldCheck className="w-5 h-5 text-[#2563EB]" />,
    badge: 'TLS 1.3 • Server-Enforced Auth',
  },
  compliance: {
    title: 'Compliance Policy',
    subtitle: 'ISO/IEC 17025:2017, NABL & BIS Laboratory Governance Framework',
    icon: <FileCheck2 className="w-5 h-5 text-[#0F9D92]" />,
    badge: 'ISO/IEC 17025 • NABL • BIS Ready',
  },
  support: {
    title: 'Technical Support Desk',
    subtitle: 'ChittorTech QA Portal Operations, SLA & Plant Lab Assistance',
    icon: <LifeBuoy className="w-5 h-5 text-[#2563EB]" />,
    badge: 'Industrial Support SLA',
  },
};

export const PortalPolicyModal: React.FC<PortalPolicyModalProps> = ({
  activeSection,
  onSelectSection,
  onClose,
}) => {
  if (!activeSection) return null;

  const meta = SECTION_META[activeSection];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="portal-policy-title"
      className="fixed inset-0 z-[100] !mt-0 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4 overflow-y-auto"
    >
      <div className="w-full max-w-2xl rounded-2xl border border-[#CBD5E1] bg-white shadow-2xl overflow-hidden my-auto max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 bg-gradient-to-r from-[#EAF3FF] via-[#F5F9FF] to-[#F0FDFA] border-b border-[#D6E8FF]">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white border border-[#D6E8FF] shadow-sm shrink-0">
              {meta.icon}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 id="portal-policy-title" className="text-base font-bold text-[#0F172A]">
                  {meta.title}
                </h2>
                <span className="rounded-full bg-white border border-[#D6E8FF] px-2 py-0.5 text-[10px] font-bold text-[#2563EB]">
                  {meta.badge}
                </span>
              </div>
              <p className="text-xs text-[#64748B] mt-0.5">{meta.subtitle}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-[#64748B] hover:bg-white hover:text-[#0F172A] transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Quick Section Switcher */}
        <div className="px-6 py-2.5 bg-[#F8FAFC] border-b border-[#E2E8F0] flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'security', label: 'Security Protocol' },
              { id: 'compliance', label: 'Compliance Policy' },
              { id: 'support', label: 'Technical Support' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectSection(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                activeSection === tab.id
                  ? 'bg-[#2563EB] text-white shadow-sm'
                  : 'bg-white border border-[#E2E8F0] text-[#475569] hover:border-[#2563EB] hover:text-[#2563EB]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Content Body */}
        <div className="p-6 overflow-y-auto space-y-4 text-xs text-[#334155] leading-relaxed">
          {activeSection === 'security' && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-1.5">
                  <div className="flex items-center gap-2 font-bold text-[#0F172A]">
                    <Lock className="w-4 h-4 text-[#2563EB]" />
                    <span>Zero-Trust Authentication &amp; CAPTCHA</span>
                  </div>
                  <p className="text-[#475569]">
                    All sign-in requests are protected by server-verified Cloudflare Turnstile human checks, single-use token replay defense, and controlled facility onboarding (no unauthorized public signup).
                  </p>
                </div>

                <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-1.5">
                  <div className="flex items-center gap-2 font-bold text-[#0F172A]">
                    <Clock className="w-4 h-4 text-[#0F9D92]" />
                    <span>3-Attempt Lockout &amp; 24-Hour Session</span>
                  </div>
                  <p className="text-[#475569]">
                    Three consecutive incorrect password attempts trigger an automatic 5-minute server-side lockout alongside per-IP rate limiting. Authenticated sessions enforce a strict 24-hour signed HttpOnly cookie lifetime.
                  </p>
                </div>

                <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-1.5">
                  <div className="flex items-center gap-2 font-bold text-[#0F172A]">
                    <Server className="w-4 h-4 text-[#2563EB]" />
                    <span>Encrypted Transport &amp; API Protection</span>
                  </div>
                  <p className="text-[#475569]">
                    All portal traffic runs over HTTPS/TLS with server-validated sessions on every laboratory API endpoint (HTTP 401 fail-closed), keeping all API secrets strictly server-side.
                  </p>
                </div>

                <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-1.5">
                  <div className="flex items-center gap-2 font-bold text-[#0F172A]">
                    <CheckCircle2 className="w-4 h-4 text-[#0F9D92]" />
                    <span>Immutable Audit Trail (Clause 7.5)</span>
                  </div>
                  <p className="text-[#475569]">
                    Every laboratory test record modification (CREATE, UPDATE, DELETE, RESTORE) logs timestamp, user identity, reason, and before/after values using append-only audit controls.
                  </p>
                </div>
              </div>
            </>
          )}

          {activeSection === 'compliance' && (
            <>
              <div className="rounded-xl border border-[#D6E8FF] bg-[#F5F9FF] p-4 space-y-1.5">
                <p className="font-bold text-[#0F172A]">
                  Industrial QA &amp; Laboratory Accreditation Alignment
                </p>
                <p className="text-[#475569]">
                  ChittorTech QA LMS is engineered to support cement and construction materials testing laboratories operating under <strong>ISO/IEC 17025:2017</strong>, <strong>NABL</strong> specific criteria, and <strong>Bureau of Indian Standards (BIS)</strong> guidelines.
                </p>
              </div>

              <div className="space-y-2.5">
                {[
                  {
                    title: 'ISO/IEC 17025:2017 Technical & Resource Controls',
                    desc: 'Structured registers for Personnel Competency (Clause 6.2), Equipment & Calibration Traceability (Clauses 6.4 & 6.5), Technical Records & Audit Trail (Clause 7.5), and Document Control (Clauses 8.2 & 8.3).',
                  },
                  {
                    title: 'BIS & Material Standards Reference Hygiene',
                    desc: 'Supports QA workflows referencing IS 269, IS 1489, IS 455, IS 4031, IS 4032, and IS 12803. Copyrighted external standard texts are never reproduced verbatim; official statutory portals remain authoritative.',
                  },
                  {
                    title: 'Data Confidentiality & Impartiality (Clauses 4.1 & 4.2)',
                    desc: 'Plant batch records, oxide analyses, calibration certificates, and SOP documents are restricted to verified facility operators and must not be shared outside authorized QA personnel.',
                  },
                  {
                    title: 'Analytical & Formula Traceability',
                    desc: 'Standard Bogue phase compositions, Lime Saturation Factor (LSF), Silica/Alumina Moduli, and oxide summations are computed deterministically with full input record retention.',
                  },
                ].map((item) => (
                  <div
                    key={item.title}
                    className="rounded-xl border border-[#E2E8F0] bg-white px-4 py-3 flex items-start gap-2.5"
                  >
                    <CheckCircle2 className="w-4 h-4 text-[#0F9D92] shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold text-[#0F172A]">{item.title}</p>
                      <p className="text-[#475569] mt-0.5">{item.desc}</p>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {activeSection === 'support' && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <a
                  href="mailto:contact@chittortech.in"
                  className="rounded-xl border border-[#D6E8FF] bg-[#F5F9FF] p-3.5 hover:border-[#2563EB] transition-colors block"
                >
                  <div className="flex items-center gap-2 font-bold text-[#2563EB]">
                    <Mail className="w-4 h-4" />
                    <span>Support Email</span>
                  </div>
                  <p className="font-mono text-[11px] text-[#0F172A] mt-1 font-semibold">
                    contact@chittortech.in
                  </p>
                  <p className="text-[10px] text-[#64748B] mt-0.5">Technical &amp; account issues</p>
                </a>

                <a
                  href="tel:+917597451057"
                  className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 hover:border-[#2563EB] transition-colors block"
                >
                  <div className="flex items-center gap-2 font-bold text-[#0F172A]">
                    <Phone className="w-4 h-4 text-[#0F9D92]" />
                    <span>QA Lab Helpline</span>
                  </div>
                  <p className="font-mono text-[11px] text-[#0F172A] mt-1 font-semibold">
                    +91 75974 51057
                  </p>
                  <p className="text-[10px] text-[#64748B] mt-0.5">Mon–Sat, 09:30 AM – 06:30 PM IST</p>
                </a>

                <a
                  href="https://chittortech.in"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 hover:border-[#2563EB] transition-colors block"
                >
                  <div className="flex items-center gap-2 font-bold text-[#0F172A]">
                    <Globe className="w-4 h-4 text-[#2563EB]" />
                    <span>Official Website</span>
                  </div>
                  <p className="font-mono text-[11px] text-[#2563EB] mt-1 font-semibold">
                    chittortech.in
                  </p>
                  <p className="text-[10px] text-[#64748B] mt-0.5">Business: business@chittortech.in</p>
                </a>
              </div>

              <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 space-y-2">
                <p className="font-bold text-[#0F172A]">
                  Response SLA &amp; Common Sign-In Assistance
                </p>
                <ul className="space-y-1.5 text-[#475569] list-disc pl-4">
                  <li>
                    <strong>P1 (Portal Access / Critical Lab Blocker):</strong> Priority response within <strong>2 business hours</strong>.
                  </li>
                  <li>
                    <strong>P2 (Reports, Calibration Registers, Excel Import):</strong> Same-day engineering assistance within <strong>6 business hours</strong>.
                  </li>
                  <li>
                    <strong>Account Locked (5-Minute Timer):</strong> Wait for the countdown on the Login screen to complete, then verify the Security Verification check before re-entering credentials.
                  </li>
                  <li>
                    <strong>New Operator Onboarding:</strong> Click <strong>Request an Account</strong> on the Sign In panel or contact your Plant QA Administrator. Logged-in users can also raise tracked tickets directly from <strong>Contact Support</strong> in the top header.
                  </li>
                </ul>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between text-[11px] text-[#64748B]">
          <span>ChittorTech QA Laboratory Management System</span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
