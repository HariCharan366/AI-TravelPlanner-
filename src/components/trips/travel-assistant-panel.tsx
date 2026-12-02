"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  Check,
  Compass,
  Loader2,
  Send,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { formatAdvisorEngineStatus } from "@/lib/ai/engine-label";
import { useSessionDraft } from "@/lib/draft-storage";
import { cn } from "@/lib/utils";
import type { AssistantMessageItem } from "@/components/trips/types";
import type { AiAdvisorProposalPayload } from "@/lib/ai/schemas";

const STARTER_PROMPTS = [
  "Which places should I visit first?",
  "Is this itinerary too busy?",
  "How can I reduce my expenses?",
  "Make Day 2 cheaper",
  "Swap an activity for something quieter",
  "Add a relaxed evening walk",
];

interface StreamDonePayload {
  type: "done";
  userMessage: AssistantMessageItem;
  assistantMessage: AssistantMessageItem;
  proposal?: AiAdvisorProposalPayload | null;
  providerUsed?: string;
  modelUsed?: string;
  fallbackUsed?: boolean;
  reasonCode?: string | null;
  fallbackReason?: string | null;
}

interface AdvisorBadgeState {
  label: string;
  isAi: boolean;
  fallbackUsed: boolean;
  explanation: string | null;
  technicalDetail: string | null;
}

export function TravelAssistantPanel({
  tripId,
  destinationName,
  initialMessages,
}: {
  tripId: string;
  destinationName: string;
  initialMessages: AssistantMessageItem[];
}) {
  const router = useRouter();
  const [messages, setMessages] = useState<AssistantMessageItem[]>(initialMessages);
  const assistantDraftKey = `trip:${tripId}:assistant:v1`;
  const emptyAssistantDraft = useMemo(
    () => ({
      question: "",
      pendingProposal: null as AiAdvisorProposalPayload | null,
    }),
    []
  );
  const { value: assistantDraft, updateDraft: updateAssistantDraft } = useSessionDraft(
    assistantDraftKey,
    emptyAssistantDraft
  );
  const question = assistantDraft.question;
  const pendingProposal = assistantDraft.pendingProposal;
  const setQuestion = (v: string) => updateAssistantDraft({ question: v });
  const setPendingProposal = (p: AiAdvisorProposalPayload | null) =>
    updateAssistantDraft({ pendingProposal: p });

  const [sending, setSending] = useState(false);
  const [streamingAnswer, setStreamingAnswer] = useState("");
  const [engineStatus, setEngineStatus] = useState<AdvisorBadgeState>({
    label: "Free AI + Built-In Fallback Ready",
    isAi: false,
    fallbackUsed: false,
    explanation: null,
    technicalDetail: null,
  });
  const [applying, setApplying] = useState(false);

  async function submitQuestion(text: string) {
    const trimmed = text.trim();
    if (!trimmed || sending) return;

    setSending(true);
    setStreamingAnswer("");
    setPendingProposal(null);

    try {
      const res = await fetch(`/api/trips/${tripId}/assistant`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "text/event-stream",
        },
        body: JSON.stringify({ question: trimmed, stream: true }),
      });

      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as { error?: string };
        toast.error(errJson.error ?? "Unable to reach Trip Advisor right now.");
        return;
      }

      const contentType = res.headers.get("content-type") ?? "";
      if (contentType.includes("text/event-stream") && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        const streamState: { donePayload: StreamDonePayload | null } = {
          donePayload: null,
        };

        const processFrame = (frame: string) => {
          for (const line of frame.split(/\r?\n/)) {
            if (!line.startsWith("data:")) continue;
            const raw = line.slice(5).trim();
            if (!raw) continue;
            const parsed = JSON.parse(raw) as
              | { type: "delta"; text: string }
              | StreamDonePayload
              | { type: "error"; error: string };

            if (parsed.type === "delta") {
              setStreamingAnswer((prev) => prev + parsed.text);
            } else if (parsed.type === "error") {
              toast.error(parsed.error);
            } else if (parsed.type === "done") {
              streamState.donePayload = parsed;
            }
          }
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const frames = buffer.split(/\r?\n\r?\n/);
          buffer = frames.pop() ?? "";

          for (const frame of frames) {
            processFrame(frame);
          }
        }
        buffer += decoder.decode();
        if (buffer.trim()) {
          for (const trailingFrame of buffer.split(/\r?\n\r?\n/)) {
            processFrame(trailingFrame);
          }
        }

        const donePayload = streamState.donePayload;
        if (donePayload?.userMessage && donePayload.assistantMessage) {
          setMessages((prev) => [
            ...prev,
            donePayload.userMessage,
            donePayload.assistantMessage,
          ]);
          setPendingProposal(donePayload.proposal ?? null);
          setEngineStatus(
            formatAdvisorEngineStatus({
              providerUsed: donePayload.providerUsed,
              modelUsed: donePayload.modelUsed,
              fallbackUsed: donePayload.fallbackUsed,
              reasonCode: donePayload.reasonCode,
              fallbackReason: donePayload.fallbackReason,
            })
          );
          setQuestion("");
        }
      } else {
        const json = (await res.json()) as {
          userMessage?: AssistantMessageItem;
          assistantMessage?: AssistantMessageItem;
          proposal?: AiAdvisorProposalPayload | null;
          providerUsed?: string;
          modelUsed?: string;
          fallbackUsed?: boolean;
          reasonCode?: string | null;
          fallbackReason?: string | null;
          error?: string;
        };
        if (!json.userMessage || !json.assistantMessage) {
          toast.error(json.error ?? "Unable to reach Trip Advisor right now.");
          return;
        }
        setMessages((prev) => [...prev, json.userMessage!, json.assistantMessage!]);
        setPendingProposal(json.proposal ?? null);
        setEngineStatus(
          formatAdvisorEngineStatus({
            providerUsed: json.providerUsed,
            modelUsed: json.modelUsed,
            fallbackUsed: json.fallbackUsed,
            reasonCode: json.reasonCode,
            fallbackReason: json.fallbackReason,
          })
        );
        setQuestion("");
      }
    } catch {
      toast.error("Network error while contacting Trip Advisor.");
    } finally {
      setSending(false);
      setStreamingAnswer("");
    }
  }

  async function handleApplyProposal() {
    if (!pendingProposal || applying) return;
    setApplying(true);
    try {
      const res = await fetch(`/api/trips/${tripId}/assistant/apply`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ proposal: pendingProposal }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        appliedCount?: number;
        summary?: string;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        toast.error(json.error ?? "Could not apply suggested changes.");
        return;
      }

      toast.success(`Applied ${json.appliedCount ?? 1} update(s): ${pendingProposal.summary}`);
      setMessages((prev) => [
        ...prev,
        {
          id: `applied-${Date.now()}`,
          role: "ASSISTANT",
          content: `Applied confirmed update: ${pendingProposal.summary}. Your itinerary and budget now reflect these changes.`,
          createdAt: new Date().toISOString(),
        },
      ]);
      setPendingProposal(null);
      router.refresh();
    } catch {
      toast.error("Network error while saving advisor updates.");
    } finally {
      setApplying(false);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <div className="space-y-4 lg:col-span-4">
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Compass className="h-5 w-5 text-primary" />
              <CardTitle className="text-lg">Grounded AI Trip Advisor</CardTitle>
            </div>
            <CardDescription>
              Grounded strictly in your saved {destinationName} schedule &amp; 7-category budget,
              with zero-cost automatic failover.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
              <span>
                Safe &amp; reviewable: never mutates saved plans silently. Edits like &ldquo;Make
                Day 2 cheaper&rdquo; show a preview diff for your confirmation first.
              </span>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Quick Prompts &amp; Adjustments
              </p>
              <div className="flex flex-col gap-2">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={sending}
                    onClick={() => void submitQuestion(prompt)}
                    className="cursor-pointer rounded-lg border border-border bg-card px-3 py-2 text-left text-xs font-medium text-foreground transition-colors hover:bg-secondary disabled:opacity-50"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card className="flex flex-col lg:col-span-8">
        <CardHeader className="space-y-2 border-b border-border pb-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-lg">Trip Guidance &amp; Plan Diffs</CardTitle>
            <Badge
              variant={engineStatus.isAi ? "verified" : "outline"}
              data-testid="advisor-engine-badge"
              title={engineStatus.technicalDetail ?? undefined}
              className="max-w-full whitespace-normal text-left break-words"
            >
              {engineStatus.label}
            </Badge>
          </div>
          {engineStatus.fallbackUsed && engineStatus.explanation ? (
            <details
              data-testid="advisor-fallback-diagnostics"
              className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-950 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-100"
            >
              <summary className="flex cursor-pointer items-center gap-1.5 font-medium">
                <AlertCircle className="h-3.5 w-3.5 shrink-0 text-amber-700 dark:text-amber-400" />
                {engineStatus.explanation}
              </summary>
              {engineStatus.technicalDetail ? (
                <p className="mt-1 font-mono text-[11px] opacity-85">
                  {engineStatus.technicalDetail}
                </p>
              ) : null}
            </details>
          ) : null}
        </CardHeader>

        <CardContent className="flex flex-1 flex-col justify-between gap-4 pt-5">
          <div className="max-h-[440px] space-y-4 overflow-y-auto pr-1">
            {messages.length === 0 && !streamingAnswer ? (
              <div className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
                Ask about pacing, cost drivers, or request targeted edits like{" "}
                <strong>&ldquo;Make Day 2 cheaper&rdquo;</strong> for{" "}
                <strong>{destinationName}</strong>.
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={cn(
                    "rounded-xl border p-4 text-sm",
                    msg.role === "USER"
                      ? "ml-auto max-w-[85%] border-primary/20 bg-primary/10 text-foreground"
                      : "mr-auto max-w-[95%] border-border bg-secondary/40 text-foreground"
                  )}
                >
                  <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {msg.role === "USER" ? "You" : "TravelMate Advisor"}
                  </p>
                  <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                </div>
              ))
            )}

            {streamingAnswer ? (
              <div className="mr-auto max-w-[95%] rounded-xl border border-primary/30 bg-primary/5 p-4 text-sm text-foreground">
                <p className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-primary">
                  <Sparkles className="h-3.5 w-3.5 animate-pulse" />
                  TravelMate Advisor (Streaming)
                </p>
                <p className="whitespace-pre-wrap leading-relaxed">{streamingAnswer}</p>
              </div>
            ) : null}
          </div>

          {pendingProposal ? (
            <div
              data-testid="advisor-proposal-diff"
              className="space-y-3 rounded-xl border border-amber-300 bg-amber-50/80 p-4 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold">Proposed Changes Preview (Unapplied)</p>
                  <p className="text-xs text-amber-900 dark:text-amber-200">
                    {pendingProposal.summary}
                  </p>
                </div>
                <Badge
                  variant="outline"
                  className="border-amber-400 bg-white text-amber-950 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"
                >
                  Est. Delta:{" "}
                  {pendingProposal.estimatedBudgetDelta <= 0
                    ? `${pendingProposal.estimatedBudgetDelta}`
                    : `+${pendingProposal.estimatedBudgetDelta}`}
                </Badge>
              </div>

              <div className="space-y-2">
                {pendingProposal.operations.map((op, index) => (
                  <div
                    key={`${op.op}-${index}`}
                    className="rounded-lg border border-amber-200 bg-white/90 px-3 py-2 text-xs dark:border-amber-900 dark:bg-card"
                  >
                    {op.op === "UPDATE_ACTIVITY" ? (
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5 font-medium">
                          <Badge variant="secondary" className="text-[10px]">
                            Day {op.dayNumber}
                          </Badge>
                          <span className="line-through text-muted-foreground">
                            {op.previousTitle} ({op.previousCost})
                          </span>
                          <ArrowRight className="h-3 w-3 text-emerald-700 dark:text-emerald-400" />
                          <span className="text-emerald-800 dark:text-emerald-300">
                            {op.newTitle} ({op.newEstimatedCost})
                          </span>
                        </div>
                        <p className="text-muted-foreground">{op.newDescription}</p>
                      </div>
                    ) : op.op === "ADD_ACTIVITY" ? (
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5 font-medium text-emerald-800 dark:text-emerald-300">
                          <Badge variant="secondary" className="text-[10px]">
                            + Day {op.dayNumber} · {op.startTime}–{op.endTime}
                          </Badge>
                          <span>
                            {op.title} (Est. {op.estimatedCost})
                          </span>
                        </div>
                        <p className="text-muted-foreground">{op.description}</p>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-1.5 font-medium">
                        <span>{op.category}:</span>
                        <span className="line-through text-muted-foreground">
                          {op.previousAmount}
                        </span>
                        <ArrowRight className="h-3 w-3 text-emerald-700 dark:text-emerald-400" />
                        <span className="text-emerald-800 dark:text-emerald-300">{op.newEstimatedAmount}</span>
                        <span className="text-muted-foreground">({op.newNotes})</span>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={applying}
                  onClick={() => setPendingProposal(null)}
                >
                  <X className="h-4 w-4" />
                  Dismiss
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={applying}
                  onClick={() => void handleApplyProposal()}
                >
                  {applying ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Saving...
                    </>
                  ) : (
                    <>
                      <Check className="h-4 w-4" />
                      Apply Changes
                    </>
                  )}
                </Button>
              </div>
            </div>
          ) : null}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitQuestion(question);
            }}
            className="space-y-3 border-t border-border pt-4"
          >
            <Textarea
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder='Ask about your itinerary or try "Make Day 2 cheaper" / "Add a relaxed evening"...'
              rows={2}
              maxLength={600}
            />
            <div className="flex justify-end">
              <Button type="submit" disabled={sending || question.trim().length < 2}>
                {sending ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Analyzing...
                  </>
                ) : (
                  <>
                    <Send className="h-4 w-4" />
                    Ask Trip Advisor
                  </>
                )}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
