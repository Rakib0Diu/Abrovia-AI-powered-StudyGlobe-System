import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import {
  AlertCircle,
  GraduationCap,
  MessageCircle,
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import { getStoredAccessToken } from '../services/api';

const rawApiUrl = (process.env.REACT_APP_API_URL || '').trim().replace(/\/+$/, '');
const API_BASE_URL = rawApiUrl.endsWith('/api')
  ? rawApiUrl.slice(0, -4)
  : rawApiUrl;

const SESSION_STORAGE_KEY = 'abrovia_chat_messages_v1';

const STARTER_CHIPS = [
  "Find Master's programs",
  'Explore scholarships',
  'Compare universities',
  'Check IELTS requirements',
  'Find affordable universities',
];

function formatTime(date) {
  return new Date(date).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function createInitialMessage() {
  return {
    id: `welcome-${Date.now()}`,
    role: 'model',
    text: "Welcome to **Abrovia AI**! I'm your Study Abroad Advisor. Ask me about destinations, universities, tuition costs, intake deadlines, English test requirements, or scholarships—or Pick a quick prompt below. ",
    timestamp: Date.now(),
    isWelcome: true,
  };
}

function loadSessionMessages() {
  try {
    const raw = sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return [createInitialMessage()];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed;
    }
  } catch {
    // Ignore storage read errors
  }
  return [createInitialMessage()];
}

const markdownComponents = {
  p: ({ children }) => <p className="mb-2.5 last:mb-0 leading-relaxed">{children}</p>,
  strong: ({ children }) => (
    <strong className="font-semibold text-slate-900 dark:text-white">{children}</strong>
  ),
  ul: ({ children }) => (
    <ul className="mb-2.5 last:mb-0 list-disc pl-4 space-y-1">{children}</ul>
  ),
  ol: ({ children }) => (
    <ol className="mb-2.5 last:mb-0 list-decimal pl-4 space-y-2">{children}</ol>
  ),
  li: ({ children }) => <li className="leading-relaxed">{children}</li>,
  a: ({ href, children }) => {
    if (href && href.startsWith('/')) {
      return (
        <Link
          to={href}
          className="font-medium text-primary-600 dark:text-primary-400 underline underline-offset-2 hover:text-primary-700 dark:hover:text-primary-300 transition-colors"
        >
          {children}
        </Link>
      );
    }
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="font-medium text-primary-600 dark:text-primary-400 underline underline-offset-2 hover:text-primary-700 dark:hover:text-primary-300 transition-colors break-all"
      >
        {children}
      </a>
    );
  },
  code: ({ children }) => (
    <code className="rounded bg-slate-200/80 dark:bg-slate-950/70 px-1.5 py-0.5 text-xs font-mono text-primary-700 dark:text-primary-300">
      {children}
    </code>
  ),
};

export default function ChatWidget() {
  const [isOpen, setIsOpen] = useState(false);
  const [hasUnread, setHasUnread] = useState(true);
  const [messages, setMessages] = useState(() => loadSessionMessages());
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [failedError, setFailedError] = useState(null);

  const messagesEndRef = useRef(null);
  const inputRef = useRef(null);
  const isOpenRef = useRef(isOpen);

  useEffect(() => {
    try {
      sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(messages));
    } catch {
      // Ignore storage write errors
    }
  }, [messages]);

  useEffect(() => {
    isOpenRef.current = isOpen;
    if (isOpen) {
      setHasUnread(false);
      const timer = setTimeout(() => {
        inputRef.current?.focus();
      }, 150);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isLoading, failedError, isOpen]);

  const requestAdvisorReply = async (conversationHistory) => {
    setIsLoading(true);
    setFailedError(null);

    const apiMessages = conversationHistory
      .filter((m) => !m.isWelcome)
      .map((m) => ({ role: m.role, text: m.text }));

    const headers = { 'Content-Type': 'application/json' };
    const token = getStoredAccessToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    try {
      const response = await fetch(`${API_BASE_URL}/api/chat`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ messages: apiMessages }),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(
          data.reply ||
          data.error ||
          'Something went wrong while contacting Abrovia AI. Please try again.'
        );
      }

      const replyText =
        data.reply ||
        'Abrovia AI returned an empty response. Please click Retry to try again.';

      setMessages((prev) => [
        ...prev,
        {
          id: `model-${Date.now()}`,
          role: 'model',
          text: replyText,
          timestamp: Date.now(),
        },
      ]);
    } catch (err) {
      const fallbackText =
        err?.message && !err.message.includes('Failed to fetch')
          ? err.message
          : 'Unable to reach Abrovia AI right now. Please check your connection and try again.';

      setFailedError(fallbackText);
    } finally {
      setIsLoading(false);
      if (!isOpenRef.current) {
        setHasUnread(true);
      }
      setTimeout(() => {
        inputRef.current?.focus();
      }, 50);
    }
  };

  const sendMessage = async (rawText) => {
    const trimmed = rawText.trim();
    if (!trimmed || isLoading) return;

    const userMsg = {
      id: `user-${Date.now()}`,
      role: 'user',
      text: trimmed,
      timestamp: Date.now(),
    };

    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    setInput('');
    await requestAdvisorReply(nextMessages);
  };

  const handleRetry = () => {
    if (isLoading) return;
    requestAdvisorReply(messages);
  };

  const handleFormSubmit = (e) => {
    e.preventDefault();
    sendMessage(input);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage(input);
    }
  };

  const handleReset = () => {
    if (isLoading) return;
    try {
      sessionStorage.removeItem(SESSION_STORAGE_KEY);
    } catch {
      // Ignore storage clear errors
    }
    setFailedError(null);
    setMessages([createInitialMessage()]);
    setInput('');
    inputRef.current?.focus();
  };

  const showStarterChips = messages.length === 1 && !isLoading && !failedError;

  return (
    <div className="fixed bottom-4 right-4 sm:bottom-6 sm:right-6 z-50 flex flex-col items-end">
      {/* Chat Panel */}
      <section
        aria-label="Abrovia AI Study Abroad Advisor"
        aria-hidden={!isOpen}
        className={`fixed inset-x-3 bottom-20 top-4 sm:inset-auto sm:bottom-24 sm:right-6 sm:w-[420px] sm:h-[620px] sm:max-h-[calc(100vh-8rem)] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl shadow-2xl shadow-slate-900/20 dark:shadow-black/60 overflow-hidden transition-all duration-300 ease-out origin-bottom-right ${isOpen
          ? 'opacity-100 translate-y-0 scale-100 pointer-events-auto'
          : 'opacity-0 translate-y-4 scale-95 pointer-events-none'
          }`}
      >
        {/* Header */}
        <header className="flex items-center justify-between gap-3 px-4 py-3.5 border-b border-slate-200 dark:border-slate-700/80 bg-gradient-to-r from-primary-600 to-primary-700 text-white shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/15 border border-white/25 text-white shadow-inner">
              <GraduationCap className="h-5 w-5" aria-hidden="true" />
              <span
                className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full bg-emerald-400 ring-2 ring-primary-700"
                title="Online"
              />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-white truncate flex items-center gap-1.5">
                Abrovia AI
                <Sparkles className="h-3.5 w-3.5 text-primary-100 shrink-0" aria-hidden="true" />
              </h2>
              <p className="text-xs text-primary-100 truncate flex items-center gap-1.5">
                <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-400" />
                Study Abroad Advisor · Online
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={handleReset}
              disabled={isLoading}
              title="Reset chat"
              aria-label="Reset chat"
              className="rounded-lg p-2 text-primary-100 hover:text-white hover:bg-white/15 transition disabled:opacity-40 disabled:pointer-events-none focus:outline-none focus:ring-2 focus:ring-white/50"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              title="Close chat"
              aria-label="Close chat"
              className="rounded-lg p-2 text-primary-100 hover:text-white hover:bg-white/15 transition focus:outline-none focus:ring-2 focus:ring-white/50"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Scrollable Message List */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5 chat-scrollbar bg-slate-50/70 dark:bg-slate-900/50">
          {messages.map((msg) => {
            const isUser = msg.role === 'user';
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm shadow-sm ${isUser
                    ? 'bg-primary-600 text-white rounded-br-sm shadow-primary-600/20'
                    : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 rounded-bl-sm'
                    }`}
                >
                  {isUser ? (
                    <p className="whitespace-pre-wrap break-words leading-relaxed">
                      {msg.text}
                    </p>
                  ) : (
                    <div className="break-words">
                      <ReactMarkdown components={markdownComponents}>
                        {msg.text}
                      </ReactMarkdown>
                    </div>
                  )}
                </div>
                <span className="mt-1.5 px-1 text-[11px] text-slate-400 dark:text-slate-500">
                  {formatTime(msg.timestamp)}
                </span>
              </div>
            );
          })}

          {/* Starter Quick-Reply Chips on Fresh Chat */}
          {showStarterChips && (
            <div className="pt-1">
              <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400 dark:text-slate-500 mb-2.5 px-0.5">
                Quick prompts
              </p>
              <div className="flex flex-wrap gap-2">
                {STARTER_CHIPS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => sendMessage(chip)}
                    className="rounded-full border border-primary-200 dark:border-primary-700/60 bg-primary-50 dark:bg-primary-900/30 px-3 py-1.5 text-xs font-medium text-primary-700 dark:text-primary-300 hover:bg-primary-600 hover:text-white dark:hover:bg-primary-600 dark:hover:text-white hover:border-primary-600 transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-primary-500/60"
                  >
                    {chip}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Animated Typing Indicator */}
          {isLoading && (
            <div
              className="flex flex-col items-start"
              aria-live="polite"
              aria-label="Abrovia AI is generating a response"
            >
              <div className="rounded-2xl rounded-bl-sm border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-3 flex items-center gap-2.5">
                <div className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-primary-500 animate-typing-dot-1" />
                  <span className="h-2 w-2 rounded-full bg-primary-500 animate-typing-dot-2" />
                  <span className="h-2 w-2 rounded-full bg-primary-500 animate-typing-dot-3" />
                </div>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Checking Abrovia catalog…
                </span>
              </div>
            </div>
          )}

          {/* Friendly Error Banner with Non-Duplicating Retry */}
          {failedError && !isLoading && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 dark:border-red-500/30 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-800 dark:text-red-100 shadow-sm"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="h-4 w-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                <div className="flex-1 min-w-0">
                  <div className="text-xs sm:text-sm leading-relaxed">
                    <ReactMarkdown components={markdownComponents}>
                      {failedError}
                    </ReactMarkdown>
                  </div>
                  <button
                    type="button"
                    onClick={handleRetry}
                    className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white px-3 py-1.5 text-xs font-medium transition focus:outline-none focus:ring-2 focus:ring-red-500"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Retry
                  </button>
                </div>
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Composer */}
        <form
          onSubmit={handleFormSubmit}
          className="p-3 border-t border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 shrink-0"
        >
          <div className="flex items-end gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 focus-within:border-primary-500 focus-within:ring-1 focus-within:ring-primary-500/50 transition">
            <label htmlFor="abrovia-chat-input" className="sr-only">
              Ask Abrovia AI a question
            </label>
            <textarea
              ref={inputRef}
              id="abrovia-chat-input"
              rows={1}
              value={input}
              disabled={isLoading}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={
                isLoading ? 'Abrovia AI is responding…' : 'Ask about programs, IELTS, scholarships…'
              }
              className="flex-1 max-h-28 resize-none bg-transparent py-1 text-sm text-slate-800 dark:text-white placeholder-slate-400 focus:outline-none disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={isLoading || !input.trim()}
              aria-label="Send message"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary-600 hover:bg-primary-700 text-white transition disabled:opacity-40 disabled:hover:bg-primary-600 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-primary-500/60"
            >
              <Send className="h-4 w-4" />
            </button>
          </div>
          <p className="mt-1.5 text-center text-[10px] text-slate-400 dark:text-slate-500">
            Enter to send · Shift+Enter for new line
          </p>
        </form>
      </section>

      {/* Floating Toggle Button */}
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-expanded={isOpen}
        aria-label={isOpen ? 'Close Abrovia AI advisor' : 'Open Abrovia AI advisor'}
        className="group relative flex h-14 w-14 items-center justify-center rounded-full bg-primary-600 hover:bg-primary-700 text-white shadow-xl shadow-primary-600/30 hover:scale-105 active:scale-95 transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-primary-500 focus:ring-offset-2 dark:focus:ring-offset-slate-900"
      >
        {!isOpen && hasUnread && (
          <span className="absolute -top-0.5 -right-0.5 flex h-4 w-4">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-4 w-4 bg-emerald-500 border-2 border-white dark:border-slate-900" />
          </span>
        )}

        <span className="relative h-6 w-6">
          <MessageCircle
            className={`absolute inset-0 h-6 w-6 transition-all duration-200 ${isOpen ? 'opacity-0 rotate-90 scale-75' : 'opacity-100 rotate-0 scale-100'
              }`}
            aria-hidden="true"
          />
          <X
            className={`absolute inset-0 h-6 w-6 transition-all duration-200 ${isOpen ? 'opacity-100 rotate-0 scale-100' : 'opacity-0 -rotate-90 scale-75'
              }`}
            aria-hidden="true"
          />
        </span>
      </button>
    </div>
  );
}
