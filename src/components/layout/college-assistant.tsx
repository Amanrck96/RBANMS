"use client";

import React, { useEffect, useRef, useState } from "react";
import { useAgent } from "agents/react";
import { Bot, Loader2, MessageSquare, Send, Trash2, X } from "lucide-react";
import type {
  AssistantState,
  ChatMessage,
  CollegeAssistantAgent,
} from "@/agents/college-assistant";

const SESSION_STORAGE_KEY = "rbanms_assistant_session_v1";

const QUICK_PROMPTS = [
  "What courses are offered?",
  "How do I apply for admission?",
  "Are scholarships available?",
  "College address & contact",
];

function getOrCreateSessionId(): string {
  if (typeof window === "undefined") return "default";
  try {
    const existing = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,64}$/.test(existing)) {
      return existing;
    }
    const created = window.crypto?.randomUUID?.() ?? `session-${Date.now()}`;
    window.localStorage.setItem(SESSION_STORAGE_KEY, created);
    return created;
  } catch {
    return "default";
  }
}

export default function CollegeAssistant() {
  const [isOpen, setIsOpen] = useState(false);
  const [sessionId, setSessionId] = useState<string>("default");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setSessionId(getOrCreateSessionId());
  }, []);

  const agent = useAgent<CollegeAssistantAgent, AssistantState>({
    agent: "CollegeAssistantAgent",
    name: sessionId,
    onOpen: () => setConnected(true),
    onClose: () => setConnected(false),
    onStateUpdate: (nextState) => {
      if (nextState && Array.isArray(nextState.messages)) {
        setMessages(nextState.messages);
      }
    },
  });

  useEffect(() => {
    if (isOpen) {
      listEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, isOpen]);

  async function submitQuestion(rawQuestion: string) {
    const question = rawQuestion.trim();
    if (!question || sending) return;

    setSending(true);
    setError(null);
    setInput("");

    try {
      if (connected && agent.readyState === WebSocket.OPEN) {
        const res = await agent.call("askQuestion", [question]);
        if (Array.isArray(res?.messages)) {
          setMessages(res.messages);
        }
      } else {
        const res = await fetch(
          `/agents/college-assistant-agent/${encodeURIComponent(sessionId)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ question }),
          }
        );
        const data = (await res.json()) as {
          messages?: ChatMessage[];
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || "Unable to reach assistant.");
        }
        if (Array.isArray(data.messages)) {
          setMessages(data.messages);
        }
      }
    } catch (err) {
      setInput(question);
      setError(
        err instanceof Error
          ? err.message
          : "Something went wrong. Please try again."
      );
    } finally {
      setSending(false);
    }
  }

  async function handleClear() {
    if (sending) return;
    setError(null);
    try {
      if (connected && agent.readyState === WebSocket.OPEN) {
        await agent.call("clearHistory");
      } else {
        await fetch(
          `/agents/college-assistant-agent/${encodeURIComponent(sessionId)}`,
          { method: "DELETE" }
        );
      }
      setMessages([]);
    } catch {
      setError("Could not clear conversation history.");
    }
  }

  return (
    <>
      {!isOpen && (
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          aria-label="Open RBANMS College Assistant"
          className="fixed bottom-6 left-6 z-50 flex items-center gap-2 h-12 px-4 rounded-full bg-blue-900 text-white shadow-lg border border-yellow-400/50 hover:bg-blue-800 transition-all duration-200 focus:outline-none focus:ring-4 focus:ring-blue-400/50"
        >
          <MessageSquare className="w-5 h-5 text-yellow-400" />
          <span className="text-sm font-semibold">Ask RBANMS AI</span>
        </button>
      )}

      {isOpen && (
        <section
          aria-label="RBANMS College Assistant"
          className="fixed bottom-6 left-4 right-4 sm:right-auto sm:left-6 sm:w-96 max-h-[75vh] z-50 flex flex-col rounded-xl border border-blue-200 bg-white shadow-2xl overflow-hidden text-slate-900"
        >
          <header className="flex items-center justify-between px-4 py-3 bg-blue-900 text-white">
            <div className="flex items-center gap-2">
              <Bot className="w-5 h-5 text-yellow-400 shrink-0" />
              <div>
                <h2 className="text-sm font-bold leading-tight">
                  RBANMS FGC Assistant
                </h2>
                <p className="text-[11px] text-blue-200">
                  {connected ? "Connected • Edge AI" : "Online • HTTPS fallback"}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1">
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={handleClear}
                  title="Clear chat history"
                  aria-label="Clear chat history"
                  className="p-1.5 rounded-md text-blue-200 hover:text-white hover:bg-blue-800 transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Close assistant"
                className="p-1.5 rounded-md text-blue-200 hover:text-white hover:bg-blue-800 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </header>

          <div className="flex-1 overflow-y-auto p-3 space-y-3 bg-slate-50 min-h-[240px]">
            {messages.length === 0 ? (
              <div className="space-y-3 text-sm text-slate-600">
                <p className="rounded-lg bg-white border border-slate-200 p-3">
                  Welcome to RBANMS First Grade College! Ask about UG/PG
                  courses, 2026 admissions, scholarships, placements, or campus
                  facilities.
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => submitQuestion(prompt)}
                      className="text-xs px-2.5 py-1.5 rounded-full bg-white border border-blue-200 text-blue-900 hover:bg-blue-50 transition-colors text-left"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex ${
                    msg.role === "user" ? "justify-end" : "justify-start"
                  }`}
                >
                  <div
                    className={`max-w-[85%] rounded-lg px-3 py-2 text-sm whitespace-pre-wrap ${
                      msg.role === "user"
                        ? "bg-blue-900 text-white"
                        : "bg-white border border-slate-200 text-slate-800"
                    }`}
                  >
                    {msg.text}
                  </div>
                </div>
              ))
            )}
            {sending && (
              <div className="flex justify-start">
                <div className="flex items-center gap-2 rounded-lg bg-white border border-slate-200 px-3 py-2 text-xs text-slate-500">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-900" />
                  Thinking...
                </div>
              </div>
            )}
            {error && (
              <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded px-2.5 py-1.5">
                {error}
              </p>
            )}
            <div ref={listEndRef} />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitQuestion(input);
            }}
            className="flex items-center gap-2 p-2.5 bg-white border-t border-slate-200"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about courses, admissions..."
              aria-label="Ask a question about RBANMS FGC"
              disabled={sending}
              className="flex-1 text-sm px-3 py-2 rounded-md border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-900/30 focus:border-blue-900"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              aria-label="Send message"
              className="p-2 rounded-md bg-blue-900 text-white hover:bg-blue-800 disabled:opacity-50 transition-colors"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </section>
      )}
    </>
  );
}
