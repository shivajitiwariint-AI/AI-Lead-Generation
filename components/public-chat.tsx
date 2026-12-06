"use client";

import { useEffect, useId, useRef, useState } from "react";
import { MessageCircle, X, Send, Loader2, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";
import styles from "./public-chat.module.css";

interface Msg {
  role: "user" | "assistant";
  content: string;
  sources?: Array<{ id: string; title: string }>;
}

const SUGGESTIONS = [
  "What does the platform do?",
  "How does lead scoring work?",
  "Real Estate help?",
  "Pricing and plans?",
];

export function PublicChat({ appearance = "dark" }: { appearance?: "dark" | "teal" }) {
  const chatId = useId();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const conversationRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const conversation = conversationRef.current;
    if (conversation) conversation.scrollTop = conversation.scrollHeight;
  }, [messages, open, busy]);

  useEffect(() => {
    if (open) closeRef.current?.focus({ preventScroll: true });
  }, [open]);

  function closeChat() {
    setOpen(false);
    launcherRef.current?.focus({ preventScroll: true });
  }

  const send = async (text: string) => {
    const content = text.trim().slice(0, 500);
    if (!content || busy) return;
    const history = messages.slice(-8).map((m) => ({ role: m.role, content: m.content.slice(0, 800) }));
    setMessages((prev) => [...prev, { role: "user", content }]);
    setInput("");
    setBusy(true);
    try {
      const res = await fetch("/api/v1/public/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: content, history }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setMessages((prev) => [
          ...prev,
          { role: "assistant", content: data?.error?.message ?? "Something went wrong. Please try again." },
        ]);
        return;
      }
      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: data.answer, sources: data.sources },
      ]);
    } catch {
      setMessages((prev) => [...prev, { role: "assistant", content: "Couldn't reach the assistant. Please try again." }]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={cn(styles.widget, appearance === "teal" && styles.teal)}
      onKeyDown={(event) => {
        if (open && event.key === "Escape") closeChat();
      }}
    >
      {open && (
        <section id={chatId} aria-labelledby={`${chatId}-title`} className={styles.panel}>
          <div className={styles.header}>
            <span className={styles.avatar}>
              <Sparkles size={18} aria-hidden="true" />
            </span>
            <div>
              <h2 id={`${chatId}-title`}>AI assistant</h2>
              <p>Ask about features, pricing, or getting started.</p>
            </div>
            <button
              ref={closeRef}
              type="button"
              onClick={closeChat}
              className={styles.close}
              aria-label="Close chat"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>

          <div ref={conversationRef} className={styles.conversation} role="log" aria-label="Conversation" tabIndex={-1}>
            {messages.length === 0 && (
              <div className={styles.suggestions}>
                {SUGGESTIONS.map((question) => (
                  <button
                    type="button"
                    key={question}
                    onClick={() => {
                      conversationRef.current?.focus({ preventScroll: true });
                      send(question);
                    }}
                  >
                    {question}
                  </button>
                ))}
              </div>
            )}
            {messages.map((m, i) => (
              <div key={i} className={cn(styles.message, m.role === "user" && styles.userMessage)}>
                <p><span className="sr-only">{m.role === "user" ? "You: " : "Assistant: "}</span>{m.content}</p>
                {m.sources && m.sources.length > 0 && (
                  <p className={styles.sources}>Based on {m.sources.map((source) => source.title).join(", ")}</p>
                )}
              </div>
            ))}
            {busy && (
              <div className={styles.pending}>
                <Loader2 size={14} className="motion-safe:animate-spin" aria-hidden="true" /> Thinking…
              </div>
            )}
          </div>

          <form
            className={styles.composer}
            onSubmit={(e) => {
              e.preventDefault();
              send(input);
            }}
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              maxLength={500}
              placeholder="Type your question"
              aria-label="Your question"
            />
            <button
              type="submit"
              disabled={busy || !input.trim()}
              className={styles.send}
              aria-label="Send message"
            >
              <Send size={17} aria-hidden="true" />
            </button>
          </form>
        </section>
      )}

      <button
        ref={launcherRef}
        type="button"
        onClick={() => (open ? closeChat() : setOpen(true))}
        className={styles.launcher}
        aria-label={open ? "Close AI chat" : appearance === "teal" ? "Ask AI" : "Open AI chat"}
        aria-expanded={open}
        aria-controls={open ? chatId : undefined}
      >
        {open ? <X size={20} aria-hidden="true" /> : <MessageCircle size={20} aria-hidden="true" />}
        {appearance === "teal" && !open && <span>Ask AI</span>}
      </button>
    </div>
  );
}
