'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Sparkles,
  X,
  Send,
  Crown,
  Lock,
  BookOpen,
  CheckCircle2,
  Minimize2,
  Maximize2,
  Clock,
  ArrowRight,
  MessageSquareText,
} from 'lucide-react';
import { KnowledgeAssistant } from './KnowledgeAssistant';

interface FloatingAiChatbotProps {
  initialOpen?: boolean;
  onOpenKnowledgeCentre: () => void;
  onRequestUpgrade?: () => void;
}

interface ChatbotMessage {
  id: string;
  sender: 'bot' | 'user';
  text: string;
  showUpgradeCard?: boolean;
  timestamp: string;
}

const QUICK_PROMPTS = [
  'IS 269 OPC chemical limits?',
  'NABL calibration traceability rules?',
  'Explain LOI & Bogue phases',
];

function nowTimeLabel(): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(new Date());
}

export const FloatingAiChatbot: React.FC<FloatingAiChatbotProps> = ({
  initialOpen = false,
  onOpenKnowledgeCentre,
  onRequestUpgrade,
}) => {
  const [isOpen, setIsOpen] = useState(initialOpen);
  const [isExpanded, setIsExpanded] = useState(false);
  const [assistantLive, setAssistantLive] = useState<boolean>(false);
  const [inputValue, setInputValue] = useState('');
  const [showUpgradePopup, setShowUpgradePopup] = useState(false);
  const scrollEndRef = useRef<HTMLDivElement>(null);

  const [messages, setMessages] = useState<ChatbotMessage[]>(() => [
    {
      id: 'welcome',
      sender: 'bot',
      text: 'Hello! I am the ChittorTech BIS & NABL AI Assistant. Ask me about cement specifications (IS 269, IS 1489, IS 455), NABL/ISO 17025 clauses, or QA diagnostics.',
      showUpgradeCard: true,
      timestamp: nowTimeLabel(),
    },
  ]);

  useEffect(() => {
    let active = true;
    fetch('/api/knowledge-centre/assistant', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data) return;
        setAssistantLive(data.comingSoon === false && Boolean(data.configured));
      })
      .catch(() => {
        // stay in Enterprise Preview chatbot state
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (isOpen) {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isOpen]);

  const handleSendMessage = (rawPrompt?: string) => {
    const query = (rawPrompt ?? inputValue).trim();
    if (!query) return;

    const ts = nowTimeLabel();
    const userMsg: ChatbotMessage = {
      id: `u-${Date.now()}`,
      sender: 'user',
      text: query,
      timestamp: ts,
    };

    const botReply: ChatbotMessage = {
      id: `b-${Date.now() + 1}`,
      sender: 'bot',
      text: `Your question ("${query}") requires an active Enterprise Premium Subscription to unlock live ChittorTech BIS & NABL AI Assistant responses. Meanwhile, you can look up official verified BIS/NABL guides free in the Knowledge & Compliance Centre.`,
      showUpgradeCard: true,
      timestamp: ts,
    };

    setMessages((prev) => [...prev, userMsg, botReply]);
    if (!rawPrompt) setInputValue('');
  };

  return (
    <>
      {/* Bottom-Right Chatbot Window */}
      {isOpen && (
        <div
          role="dialog"
          aria-label="ChittorTech BIS & NABL AI Assistant"
          className={`fixed bottom-20 right-4 sm:right-6 z-50 rounded-2xl border border-slate-500 bg-white shadow-2xl flex flex-col overflow-hidden transition-all duration-200 animate-in fade-in slide-in-from-bottom-4 ${
            isExpanded
              ? 'w-[740px] max-w-[calc(100vw-2rem)] h-[calc(100vh-6.25rem)]'
              : 'w-[480px] sm:w-[500px] max-w-[calc(100vw-2rem)] h-[650px] max-h-[calc(100vh-6.25rem)]'
          }`}
        >
          {/* Chatbot Top Header */}
          <div className="shrink-0 bg-gradient-to-r from-[#1E40AF] via-[#2563EB] to-[#1D4ED8] text-white px-4 py-3.5 flex items-center justify-between gap-2 border-b border-blue-700">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/15 border border-white/25 backdrop-blur-xs">
                <Bot className="w-5 h-5 text-white" />
                <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-emerald-400 ring-2 ring-[#2563EB]" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <h3 className="text-xs sm:text-sm font-bold truncate">
                    ChittorTech AI Assistant
                  </h3>
                  <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-400/20 border border-amber-300/40 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-amber-200">
                    <Crown className="w-2.5 h-2.5" />
                    {assistantLive ? 'LIVE' : 'PRO'}
                  </span>
                </div>
                <p className="text-[10px] text-blue-100 truncate">
                  BIS Cement Standards &bull; NABL / ISO 17025 QA Bot
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setIsExpanded((prev) => !prev)}
                title={isExpanded ? 'Restore default size' : 'Expand chatbot window'}
                className="p-1.5 rounded-lg text-blue-100 hover:text-white hover:bg-white/15 transition-colors hidden sm:inline-flex"
              >
                {isExpanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                title="Close chat"
                className="p-1.5 rounded-lg text-blue-100 hover:text-white hover:bg-white/15 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Chatbot Body */}
          {assistantLive ? (
            <div className="flex-1 overflow-y-auto p-3 bg-slate-50">
              <KnowledgeAssistant
                onOpenSource={() => {
                  setIsOpen(false);
                  onOpenKnowledgeCentre();
                }}
              />
            </div>
          ) : (
            <>
              {/* Top Tier Status Ribbon */}
              <div className="shrink-0 bg-[#EAF3FF] border-b border-slate-300 px-3.5 py-2 flex items-center justify-between gap-2 text-[11px]">
                <span className="inline-flex items-center gap-1.5 font-bold text-[#1E3A8A]">
                  <Lock className="w-3 h-3 text-amber-600" />
                  <span>Standard Plan • Premium Add-On</span>
                </span>
                <button
                  type="button"
                  onClick={() => setShowUpgradePopup(true)}
                  className="font-bold text-[#2563EB] hover:underline inline-flex items-center gap-0.5"
                >
                  <span>Upgrade</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>

              {/* Chat Message Stream */}
              <div className="flex-1 overflow-y-auto p-3.5 space-y-3 bg-[#F8FAFC]">
                {messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${
                      msg.sender === 'user' ? 'items-end' : 'items-start'
                    }`}
                  >
                    <div
                      className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed shadow-2xs ${
                        msg.sender === 'user'
                          ? 'bg-[#2563EB] text-white rounded-br-sm font-medium'
                          : 'bg-white text-slate-800 border border-slate-300 rounded-bl-sm space-y-2.5'
                      }`}
                    >
                      <p>{msg.text}</p>

                      {msg.sender === 'bot' && msg.showUpgradeCard && (
                        <div className="rounded-xl bg-[#F5F9FF] border border-blue-200 p-2.5 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-amber-800 bg-amber-50 border border-amber-300 px-2 py-0.5 rounded-full">
                              <Crown className="w-2.5 h-2.5 text-amber-600" />
                              Enterprise Premium
                            </span>
                            <span className="text-[10px] font-semibold text-slate-500">
                              Coming Soon
                            </span>
                          </div>
                          <ul className="space-y-1 text-[11px] text-slate-700">
                            <li className="flex items-center gap-1.5">
                              <CheckCircle2 className="w-3 h-3 text-[#0F9D92] shrink-0" />
                              <span>IS 269 / 1489 / 455 &amp; NABL 17025 AI</span>
                            </li>
                            <li className="flex items-center gap-1.5">
                              <CheckCircle2 className="w-3 h-3 text-[#0F9D92] shrink-0" />
                              <span>English, Hindi &amp; Hinglish QA Support</span>
                            </li>
                          </ul>
                          <div className="flex flex-wrap gap-1.5 pt-0.5">
                            <button
                              type="button"
                              onClick={() => setShowUpgradePopup(true)}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#2563EB] hover:bg-blue-700 px-2.5 py-1.5 text-[11px] font-bold text-white transition-colors"
                            >
                              <Crown className="w-3 h-3 text-amber-200" />
                              <span>Upgrade Plan</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setIsOpen(false);
                                onOpenKnowledgeCentre();
                              }}
                              className="inline-flex items-center gap-1 rounded-lg bg-white border border-slate-400 hover:border-blue-600 px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 hover:text-blue-700 transition-colors"
                            >
                              <BookOpen className="w-3 h-3 text-blue-600" />
                              <span>Knowledge Centre</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                    <span className="text-[9px] text-slate-400 font-mono mt-1 px-1">
                      {msg.sender === 'bot' ? 'ChittorTech AI' : 'You'} &bull; {msg.timestamp}
                    </span>
                  </div>
                ))}

                {/* Quick Prompt Suggestions */}
                <div className="pt-1 space-y-1.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                    Suggested Queries
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_PROMPTS.map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => handleSendMessage(q)}
                        className="text-left text-[11px] font-medium text-blue-800 bg-white hover:bg-[#EAF3FF] border border-slate-300 hover:border-blue-400 rounded-full px-2.5 py-1 transition-colors"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>

                <div ref={scrollEndRef} />
              </div>

              {/* Bottom Chat Composer Input */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSendMessage();
                }}
                className="shrink-0 bg-white border-t border-slate-400 p-2.5 flex items-center gap-2"
              >
                <input
                  type="text"
                  value={inputValue}
                  onChange={(e) => setInputValue(e.target.value)}
                  placeholder="Ask BIS standards or NABL clauses..."
                  className="flex-1 rounded-xl border border-slate-400 bg-slate-50 px-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                />
                <button
                  type="submit"
                  disabled={!inputValue.trim()}
                  title="Send message"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white shadow-xs transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </>
          )}
        </div>
      )}

      {/* Floating Bottom-Right Launcher Button */}
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-label={isOpen ? 'Close AI Assistant Chatbot' : 'Open AI Assistant Chatbot'}
        className="fixed bottom-5 right-4 sm:right-6 z-50 group inline-flex items-center gap-2.5 rounded-full bg-gradient-to-r from-[#2563EB] to-[#1D4ED8] hover:from-[#1D4ED8] hover:to-[#1E40AF] text-white px-4 py-3 shadow-xl border border-blue-400/50 transition-all hover:scale-[1.03] focus:outline-none focus:ring-4 focus:ring-blue-500/30"
      >
        {isOpen ? (
          <>
            <X className="w-5 h-5" />
            <span className="text-xs font-bold tracking-wide pr-0.5">Close AI Chat</span>
          </>
        ) : (
          <>
            <span className="relative flex items-center justify-center">
              <MessageSquareText className="w-5 h-5" />
              <span className="absolute -top-1 -right-1 flex h-2.5 w-2.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-300 opacity-75" />
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-400 border border-[#1D4ED8]" />
              </span>
            </span>
            <span className="text-xs font-bold tracking-wide">AI Assistant</span>
            <Sparkles className="w-3.5 h-3.5 text-amber-200 hidden sm:inline" />
          </>
        )}
      </button>

      {/* Enterprise Upgrade Coming Soon Modal */}
      {showUpgradePopup && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/45 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-500 bg-white shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="bg-gradient-to-r from-[#EAF3FF] via-[#F5F9FF] to-[#CCFBF1]/40 border-b border-slate-300 px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white border border-blue-200 shadow-xs">
                  <Crown className="w-4 h-4 text-amber-600" />
                </div>
                <div>
                  <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#2563EB]">
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-500 animate-pulse" />
                    Coming Soon
                  </span>
                  <h4 className="text-sm font-bold text-slate-900">
                    ChittorTech Enterprise AI Upgrade
                  </h4>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowUpgradePopup(false)}
                className="rounded-lg p-1 text-slate-500 hover:bg-white hover:text-slate-900 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="rounded-xl border border-amber-300 bg-amber-50/80 px-4 py-3 flex items-start gap-3">
                <Clock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div className="text-xs text-amber-900 space-y-1">
                  <p className="font-bold">Enterprise Activation — Coming Soon</p>
                  <p className="leading-relaxed">
                    Self-serve subscription upgrades for the{' '}
                    <strong>ChittorTech BIS &amp; NABL AI Assistant</strong> are launching shortly.
                    All Knowledge &amp; Compliance Centre modules remain active on your current plan.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                {onRequestUpgrade && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowUpgradePopup(false);
                      setIsOpen(false);
                      onRequestUpgrade();
                    }}
                    className="rounded-xl border border-slate-400 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:border-blue-600 hover:text-blue-700 transition-colors"
                  >
                    Contact Support
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowUpgradePopup(false)}
                  className="rounded-xl bg-[#2563EB] hover:bg-blue-700 px-5 py-2 text-xs font-semibold text-white transition-colors"
                >
                  Got It
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

