// src/features/ai-cfo/AiCfoChat.tsx
"use client";

import React, { useState, useRef, useEffect, useCallback, useLayoutEffect   } from "react";
import { 
  CheckCircle2, ArrowUpRight, PlusCircle, 
  Send, Clock, TerminalSquare, ShieldAlert,
  Brain, FileText, Activity, RotateCcw, ArrowDown 
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { supabase } from "@/lib/supabase";
import { detectRangeMode, ubDay, type RangeMode } from "@/lib/ubDate";
import { chatErrorMessage, isTransientChatFailure } from "@/lib/chatError";
import { fixMnBusinessSpelling } from "@/ai/runtime/mnSpelling";
import {
  decisionResultText,
  describeProposal,
  splitProposalSegments,
  type ProposalCard,
} from "./proposalCards";

interface AiCfoChatProps {
  activeClient: string;
  startDate: string;
  endDate: string;
  rangeMode?: RangeMode;
}

interface ChatMessage {
  id: string;
  sender: "owner" | "ai";
  text: string;
  timeTakenMs?: number; 
}

// THE EMOJI SHIELD: Mathematically strips all Unicode emojis
const stripEmojis = (str: string) => {
  if (!str) return "";
  return str.replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}]/gu, "");
};

export default function AiCfoChat({
  activeClient,
  startDate,
  endDate,
  rangeMode,
}: AiCfoChatProps) {
  const [cfoChatInput, setCfoChatInput] = useState("");
  const chatInputRef = useRef<HTMLTextAreaElement | null>(null);
  // Бичих тусам өндөр нь өснө, max-h-40 хүртэл.
  useLayoutEffect(() => {
    const el = chatInputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 160) + "px";
  }, [cfoChatInput]);
  const [cfoChatHistory, setCfoChatHistory] = useState<ChatMessage[]>([]);
  const [isCfoLoading, setIsCfoLoading] = useState(false);
  const [isHistoryLoading, setIsHistoryLoading] = useState(true);
  const [executedProposals, setExecutedProposals] = useState<Record<string, string>>({});
  const [proposalErrors, setProposalErrors] = useState<Record<string, string>>({});
  const [savingProposals, setSavingProposals] = useState<Record<string, boolean>>({});
  const proposalLockRef = useRef<Set<string>>(new Set());
  
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const chatContainerRef = useRef<HTMLDivElement>(null);
const isScrolledUpRef = useRef(false); 
  const [showScrollButton, setShowScrollButton] = useState(false); 


  // Чат нь тусдаа хайрцаггүй: самбарын үндсэн хуудастай хамт гүйнэ.
  const scrollToBottom = (behavior: ScrollBehavior = "smooth") => {
    isScrolledUpRef.current = false;
    setShowScrollButton(false);
    const page = chatContainerRef.current?.closest("main");
    if (page) page.scrollTo({ top: page.scrollHeight, behavior });
  };
const fetchChatHistory = useCallback(async () => {
    if (!activeClient) return;
    setIsHistoryLoading(true);
    try {
      const { data, error } = await supabase
        .from("ai_chat_messages")
        .select("id, role, content, created_at")
        .eq("client_id", activeClient.trim())
        .order("created_at", { ascending: false }) // 1. Хамгийн сүүлийн ШИНЭ мессежүүдийг татна
        .limit(40);

      if (!error && data && data.length > 0) {
    
        const latestInOrder = [...data].reverse();

        setCfoChatHistory(
          latestInOrder.map((msg) => ({
            id: msg.id,
            sender: msg.role === "owner" ? "owner" : "ai",
            text: stripEmojis(msg.content),
          }))
        );
      }
    } catch (err) {
      console.error("Chat history load error:", err);
    } finally {
      setIsHistoryLoading(false);
    }
  }, [activeClient]);

  useEffect(() => {
    fetchChatHistory();
  }, [fetchChatHistory]);

   useEffect(() => {
    const container = chatContainerRef.current;
    const page = container?.closest("main");
    if (!container || !page) return;

    const handleScroll = () => {
      if (container.clientHeight === 0) return;
      // Хамгийн доод цэгээс 150px дээшээ явсан бол сумыг харуулна
      setShowScrollButton(page.scrollHeight - page.scrollTop - page.clientHeight > 150);
    };

    const observer = new ResizeObserver(() => {
      // 1. Чат дэлгэцэнд бодитоор ил гарсан үед л ажиллана (height > 0)
      if (container.clientHeight > 0) {
        // 2. Хэрэв хэрэглэгч өөрөө дээшээ гараараа гүйлгээгүй бол ҮРГЭЛЖ хамгийн доор нь байлгана
        if (!isScrolledUpRef.current) {
          page.scrollTop = page.scrollHeight;
        }
      }
    });

    observer.observe(container);
    observer.observe(page);
    page.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      observer.disconnect();
      page.removeEventListener("scroll", handleScroll);
    };
  }, [cfoChatHistory.length, isHistoryLoading]);


    // Шинээр өөрөө мессеж илгээх үед зөөлөн доошлуулах
  useEffect(() => {
    if (isCfoLoading) {
      scrollToBottom("smooth");
    }
  }, [isCfoLoading]);

  const handleApproveProposal = async (card: ProposalCard, cardKey: string) => {
    const view = describeProposal(card);
    if (!view.save) return;
    if (proposalLockRef.current.has(cardKey) || executedProposals[cardKey]) return;
    proposalLockRef.current.add(cardKey);
    setSavingProposals((prev) => ({ ...prev, [cardKey]: true }));
    setProposalErrors((prev) => {
      const next = { ...prev };
      delete next[cardKey];
      return next;
    });
    let saved = false;
    try {
      let doneText = view.doneText;
      if (view.save === "alert") {
        const { data: { session } } = await supabase.auth.getSession();
        const res = await fetch("/api/alerts/decision", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session?.access_token || ""}`,
          },
          body: JSON.stringify({ alertId: card.alertId, decision: "approve" }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(typeof json.error === "string" ? json.error : "");
        doneText = decisionResultText(json.alert?.status, view.doneText);
      } else if (view.save === "price") {
        const proposedPrice = Number(card.payload.proposedPrice);
        const { error } = await supabase
          .from("products")
          .update({ selling_price: proposedPrice })
          .ilike("name", String(card.payload.productName))
          .eq("client_id", activeClient);

        if (error) throw error;
      } else if (view.save === "task") {
        const { error } = await supabase.from("tasks").insert([
          {
            client_id: activeClient,
            role: typeof card.payload.role === "string" && card.payload.role.trim() ? card.payload.role : "Бүх ажилтан",
            task_name: String(card.payload.taskName),
            weight: Number(card.payload.weight) || 10,
            is_active: true,
          },
        ]);

        if (error) throw error;
      }
      saved = true;
      setExecutedProposals((prev) => ({ ...prev, [cardKey]: doneText }));
    } catch {
      setProposalErrors((prev) => ({
        ...prev,
        [cardKey]: "Хадгалагдсангүй. Дахин оролдоно уу.",
      }));
    } finally {
      if (!saved) proposalLockRef.current.delete(cardKey);
      setSavingProposals((prev) => ({ ...prev, [cardKey]: false }));
    }
  };

  const handleChatSubmit = async (e?: React.FormEvent, directText?: string) => {
    if (e) e.preventDefault();
    const text = directText || cfoChatInput.trim();
    if (!text) return;

    const msgId = Date.now().toString();
    
    // Strip emojis from user input too, maintaining the strict terminal vibe
    setCfoChatHistory((prev) => [...prev, { id: `u-${msgId}`, sender: "owner", text: stripEmojis(text) }]);
    setCfoChatInput("");
    setIsCfoLoading(true);

    const startTime = performance.now();

    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token || "";

            const payload = {
          tenantClientId: activeClient,
          workerName: "Owner",
          text,
          userRole: "owner",
          startDate: ubDay(startDate),
          endDate: ubDay(endDate),
          rangeMode: rangeMode || detectRangeMode(ubDay(startDate), ubDay(endDate)),
        };
      const headers = {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        };
      let res = await fetch("/api/kiosk-ai", {
          method: "POST",
          headers,
          body: JSON.stringify(payload),
        });
      if (!res.ok && isTransientChatFailure(`HTTP ${res.status}`)) {
        res = await fetch("/api/kiosk-ai", {
          method: "POST",
          headers,
          body: JSON.stringify(payload),
        });
      }

      if (!res.ok) {
        const errBody = await res.json().catch(() => null);
        if (errBody?.code === "starter_upgrade" && typeof errBody.message === "string") {
          setCfoChatHistory((prev) => [
            ...prev,
            { id: `err-${msgId}`, sender: "ai", text: errBody.message },
          ]);
          return;
        }
        throw new Error(`HTTP ${res.status}`);
      }


      if (res.body) {
        setCfoChatHistory((prev) => [...prev, { id: `ai-${msgId}`, sender: "ai", text: "" }]);
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let accumulatedText = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          
          // Immediately strip emojis from the incoming stream chunks
          const chunk = decoder.decode(value, { stream: true });
          accumulatedText = fixMnBusinessSpelling(accumulatedText + stripEmojis(chunk));

          setCfoChatHistory((prev) => {
            const updated = [...prev];
            updated[updated.length - 1].text = accumulatedText;
            return updated;
          });
        }
      }
    } catch (err: any) {
      setCfoChatHistory((prev) => [
        ...prev,
        { id: `err-${msgId}`, sender: "ai", text: chatErrorMessage(err) },
      ]);
    } finally {
      const endTime = performance.now();
      setCfoChatHistory((prev) => {
        const updated = [...prev];
        if (updated.length > 0 && updated[updated.length - 1].sender === "ai") {
          updated[updated.length - 1].timeTakenMs = endTime - startTime;
        }
        return updated;
      });
      setIsCfoLoading(false);
    }
  };



  const renderMessageContent = (fullText: string, messageIndex: number) => {
    // Final safeguard: Double check the full text has no emojis before rendering
    const cleanText = fixMnBusinessSpelling(stripEmojis(fullText));
    
    const markdownComponents = {
      table: ({ node, ...props }: any) => (
        <div className="max-w-full overflow-x-auto">
          <table className="w-full my-3 border-collapse border border-zinc-800 text-[15px] rounded-xl" {...props} />
        </div>
      ),
      thead: ({ node, ...props }: any) => (
        <thead className="bg-zinc-900 text-zinc-300 border-b border-zinc-800 font-bold" {...props} />
      ),
      th: ({ node, ...props }: any) => (
        <th className="border border-zinc-800 px-3 py-2 text-left font-black" {...props} />
      ),
      td: ({ node, ...props }: any) => (
        <td className="border border-zinc-800/80 px-3 py-1.5 text-zinc-300 font-mono text-sm" {...props} />
      ),
      strong: ({ node, ...props }: any) => (
        <strong className="text-white font-black" {...props} />
      ),
    };

    const parts: React.ReactNode[] = [];
    splitProposalSegments(cleanText).forEach((segment, segmentIndex) => {
      if (segment.type === "text") {
        if (!segment.text.trim()) return;
        parts.push(
          <div key={`md-${segmentIndex}`} className="prose prose-invert max-w-full min-w-0 text-[15px] leading-relaxed break-words">
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
              {segment.text}
            </ReactMarkdown>
          </div>
        );
        return;
      }

      const card = segment.card;
      const view = describeProposal(card);
      const cardKey = `card-${messageIndex}-${segmentIndex}`;
      const isExecuted = executedProposals[cardKey];
      const isSaving = !!savingProposals[cardKey];
      const saveError = proposalErrors[cardKey];

      parts.push(
        <div
          key={cardKey}
          className="my-3 p-4 rounded-2xl bg-zinc-950 border border-zinc-700/80 shadow-lg space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-black uppercase tracking-wider text-white flex items-center gap-1.5">
              {card.kind === "UPDATE_MENU_PRICE" ? (
                <ArrowUpRight className="h-4 w-4 text-zinc-400" />
              ) : (
                <PlusCircle className="h-4 w-4 text-zinc-400" />
              )}
              {view.title}
            </span>
            {view.save && !isExecuted && (
              <span className="text-[10px] bg-zinc-800 text-zinc-400 px-2 py-0.5 rounded font-mono">
                Зөвшөөрөл хүлээгдэж байна
              </span>
            )}
          </div>

          <div className="text-sm space-y-1">
            {view.lines.map((line, lineIndex) => (
              <p
                key={lineIndex}
                className={`whitespace-pre-wrap break-words ${lineIndex === 0 && card.kind !== "unknown" ? "text-white font-bold text-[15px]" : "text-zinc-300"}`}
              >
                {line}
              </p>
            ))}
            {view.effect && (
              <p className="text-zinc-400 text-sm mt-1 whitespace-pre-wrap break-words">{view.effect}</p>
            )}
          </div>

          {view.save && (
            <div className="pt-2 border-t border-zinc-800 flex flex-col items-end gap-2">
              {isExecuted ? (
                <span className="text-sm font-bold text-white flex items-center gap-1">
                  <CheckCircle2 className="h-4 w-4" /> {isExecuted}
                </span>
              ) : (
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => handleApproveProposal(card, cardKey)}
                  className="bg-white hover:bg-zinc-200 text-zinc-950 font-black px-4 py-1.5 rounded-xl text-sm transition active:scale-95 flex items-center gap-1 shadow cursor-pointer disabled:opacity-50 disabled:cursor-default"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" /> {isSaving ? "Хадгалж байна" : saveError ? "Дахин оролдох" : "Зөвшөөрөх"}
                </button>
              )}
              {saveError && !isExecuted && (
                <span className="text-sm text-red-300" role="alert">{saveError}</span>
              )}
            </div>
          )}
        </div>
      );
    });

    return parts;
  };

  return (
    <div className="w-full max-w-full min-w-0 mx-auto bg-zinc-950 rounded-2xl border border-zinc-800/80 flex flex-col min-h-[60dvh] shadow-2xl relative overflow-x-clip font-sans">
        {showScrollButton && (
        <button
          onClick={() => scrollToBottom("smooth")}
          className="fixed bottom-28 right-1/2 translate-x-1/2 sm:translate-x-0 sm:right-8 z-50 bg-zinc-800/90 hover:bg-zinc-700 text-zinc-300 p-2 rounded-full border border-zinc-700 shadow-2xl transition-all active:scale-95 animate-in fade-in zoom-in-95 cursor-pointer"
          title="Хамгийн сүүлийн мессеж рүү очих"
        >
          <ArrowDown className="h-3 w-3" />
        </button>
      )}
      {/* CHAT HISTORY (Auto-scrolls) */}
      <div ref={chatContainerRef} className="flex-1 min-w-0 max-w-full p-4 space-y-6 sm:p-6 overflow-x-clip">
        
        {/* ========================================================= */}
        {/* THE EMPTY STATE GUIDANCE (Only shows at the start) */}
        {/* ========================================================= */}
        {cfoChatHistory.length === 0 && (
          <div className="max-w-2xl mx-auto mt-4 sm:mt-10 space-y-8 animate-in fade-in zoom-in-95 duration-500">
            <div className="text-center space-y-3">
              <TerminalSquare className="h-10 w-10 mx-auto text-zinc-700 mb-2 opacity-50" />
              <p className="text-xs font-mono tracking-widest text-zinc-500 uppercase">Систем бэлэн</p>
            </div>

            <div className="bg-zinc-900/40 border border-zinc-800/80 rounded-3xl p-6 shadow-inner">
              <h3 className="text-sm font-black text-zinc-300 mb-5 uppercase tracking-wider border-b border-zinc-800/60 pb-3">
                Хийж чадах үйлдлүүд
              </h3>
              
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                <div className="space-y-1.5">
                  <div className="text-white font-bold text-[15px] flex items-center gap-2">
                    <Activity className="h-4 w-4 text-zinc-500"/> 1. Санхүү & Өртөг
                  </div>
                  <p className="text-sm text-zinc-500 leading-relaxed">
                    Цэвэр ашиг, P&L, касс/дансны зөрүү болон түүхий эдийн өртгийн хуваарилалтыг шинжлэх.
                  </p>
                </div>
                
                <div className="space-y-1.5">
                  <div className="text-white font-bold text-[15px] flex items-center gap-2">
                    <ShieldAlert className="h-4 w-4 text-zinc-500"/> 2. Алдагдал & Хяналт
                  </div>
                  <p className="text-sm text-zinc-500 leading-relaxed">
                    Тайлбаргүй алдагдал, ажилчдын хаягдал болон хулгайн эрсдэлийг илрүүлэх.
                  </p>
                </div>
                
                <div className="space-y-1.5">
                  <div className="text-white font-bold text-[15px] flex items-center gap-2">
                    <FileText className="h-4 w-4 text-zinc-500"/> 3. Үйлдэл гүйцэтгэх
                  </div>
                  <p className="text-sm text-zinc-500 leading-relaxed">
                    Алдагдалтай цэсний үнийг нэмэх санал гаргах, ажилтнуудад шинэ даалгавар үүсгэх.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <div className="text-white font-bold text-[15px] flex items-center gap-2">
                    <Brain className="h-4 w-4 text-zinc-500"/> 4. Санах ой & Дүрэм
                  </div>
                  <p className="text-sm text-zinc-500 leading-relaxed">
                    Өмнө гарч байсан асуудлуудын түүхийг санах, нийлүүлэгчийн мэдээлэл хадгалах/сэргээх.
                  </p>
                </div>
              </div>
            </div>

            {/* CLICKABLE QUICK PROMPTS */}
            <div className="space-y-3">
              <p className="text-[10px] font-black uppercase tracking-widest text-zinc-600 text-center">Шууд асуух жишээнүүд:</p>
              <div className="flex flex-wrap justify-center gap-2">
                <button 
                  onClick={() => handleChatSubmit(undefined, "Энэ сарын цэвэр ашиг ба P&L тайланг задалж харуул")}
                  className="bg-zinc-900 border border-zinc-800 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 px-4 py-2 rounded-full text-sm font-medium transition cursor-pointer"
                >
                  "Энэ сарын цэвэр ашиг ба P&L тайланг задалж харуул"
                </button>
                <button 
                  onClick={() => handleChatSubmit(undefined, "Өртөг өссөнөөс болж алдагдалтай байгаа цэс байна уу? Үнэ нэмэх санал гарга")}
                  className="bg-zinc-900 border border-zinc-800 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 px-4 py-2 rounded-full text-sm font-medium transition cursor-pointer"
                >
                  "Өртөг өссөн цэс байна уу? Үнэ нэмэх санал гарга"
                </button>
                <button 
                  onClick={() => handleChatSubmit(undefined, "Сүүлийн үед хамгийн их алдагдаж, хаягдаж байгаа бараа юу байна?")}
                  className="bg-zinc-900 border border-zinc-800 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 px-4 py-2 rounded-full text-sm font-medium transition cursor-pointer"
                >
                  "Хамгийн их алдагдаж, хаягдаж байгаа бараа юу байна?"
                </button>
              </div>
            </div>
          </div>
        )}

        {cfoChatHistory.map((msg, i) => (
          <div key={msg.id} className="flex flex-col w-full min-w-0 max-w-full">
            {msg.sender === "owner" ? (
              // USER MESSAGE
              <div className="self-end max-w-[85%] break-words bg-zinc-800/60 border border-zinc-700/50 text-zinc-200 px-5 py-3 rounded-2xl rounded-tr-sm text-[15px] shadow-sm">
                {msg.text}
              </div>
            ) : (
              // AI MESSAGE
              <div className="self-start w-full min-w-0 max-w-full pr-10 text-[15px] text-zinc-300 space-y-2 mt-2">
                <div className="pl-4 border-l-2 border-zinc-800/80 min-w-0 max-w-full break-words">
                  {renderMessageContent(msg.text, i)}
                </div>

                {/* GROK-STYLE TIMER */}
                {msg.timeTakenMs && (
                  <div className="pl-4 pt-2 flex items-center gap-1.5 text-xs font-mono text-zinc-600">
                   
                    <span>{(msg.timeTakenMs / 1000).toFixed(2)}s ажилласан</span>
                  </div>
                )}
      
              </div>
            )}
          </div>
        ))}
        
        {/* GROK-STYLE THINKING INDICATOR */}
        {isCfoLoading && (
          <div className="self-start w-full pr-10 text-[15px] text-zinc-300 mt-4">
            <div className="flex items-center gap-3 text-zinc-500 font-mono text-sm pl-4 border-l-2 border-zinc-800/80">
              <div className="h-3.5 w-3.5 border-[2px] border-zinc-700 border-t-zinc-400 rounded-full animate-spin" />
              <span>Ажиллаж байна</span>
            </div>
          </div>
        )}
        
        <div ref={messagesEndRef} className="h-4" />
      </div>

      {/* GROK-STYLE INPUT STICKY AT BOTTOM */}
      <div className="sticky bottom-0 z-10 p-4 bg-zinc-950 border-t border-zinc-800/50 rounded-b-2xl shrink-0">
        <form 
          onSubmit={(e) => handleChatSubmit(e)} 
          className="flex gap-2 items-end bg-zinc-900 border border-zinc-800 rounded-2xl p-1.5 focus-within:border-zinc-600 transition-colors shadow-inner"
        >
          <textarea
            ref={chatInputRef}
            rows={1}
            value={cfoChatInput}
            onChange={(e) => setCfoChatInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
              // Утас/мэдрэгчтэй дэлгэц: Enter шинэ мөр нэмнэ, илгээх товч илгээнэ.
              if (window.matchMedia("(pointer: coarse)").matches) return;
              e.preventDefault();
              if (!isCfoLoading && cfoChatInput.trim()) void handleChatSubmit();
            }}
            placeholder="Асуулт асуух"
            className="flex-1 min-w-0 resize-none bg-transparent px-4 py-3 text-white focus:outline-none text-[15px] leading-6 placeholder:text-zinc-600 font-mono max-h-40 overflow-y-auto"
            autoComplete="off"
          />
          <button
            type="submit"
            disabled={isCfoLoading || !cfoChatInput.trim()}
            className="bg-white text-zinc-950 p-3 rounded-xl transition hover:scale-95 disabled:opacity-30 disabled:hover:scale-100 cursor-pointer"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>
    </div>
  );
}