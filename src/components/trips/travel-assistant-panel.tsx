"use client";

import { useState } from "react";
import { Loader2, Send, ShieldCheck, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { AssistantMessageItem } from "@/components/trips/types";

const STARTER_PROMPTS = [
  "Which places should I visit first?",
  "Is this itinerary too busy?",
  "How can I reduce my expenses?",
  "Can you suggest a cheaper restaurant approach?",
  "What should I carry for this trip?",
];

export function TravelAssistantPanel({
  tripId,
  destinationName,
  initialMessages,
}: {
  tripId: string;
  destinationName: string;
  initialMessages: AssistantMessageItem[];
}) {
  const [messages, setMessages] = useState<AssistantMessageItem[]>(initialMessages);
  const [question, setQuestion] = useState("");
  const [sending, setSending] = useState(false);

  async function submitQuestion(text: string) {
    const trimmed = text.trim();
    if (!trimmed || sending) return;

    setSending(true);
    try {
      const res = await fetch(`/api/trips/${tripId}/assistant`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: trimmed }),
      });
      const json = (await res.json()) as {
        userMessage?: AssistantMessageItem;
        assistantMessage?: AssistantMessageItem;
        error?: string;
      };
      if (!res.ok || !json.userMessage || !json.assistantMessage) {
        toast.error(json.error ?? "Unable to reach AI Travel Assistant.");
        return;
      }

      setMessages((prev) => [...prev, json.userMessage!, json.assistantMessage!]);
      setQuestion("");
    } catch {
      toast.error("Network error while contacting AI Travel Assistant.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <div className="space-y-4 lg:col-span-4">
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-primary" />
              <CardTitle className="text-lg">Contextual Assistant</CardTitle>
            </div>
            <CardDescription>
              Ask questions grounded in your saved {destinationName} trip.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
              <span>
                Read-only safety: the assistant never modifies your saved itinerary or budget
                automatically. Apply edits yourself in the Itinerary or Budget tabs.
              </span>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Quick Questions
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
        <CardHeader className="border-b border-border pb-4">
          <div className="flex items-center justify-between">
            <CardTitle className="text-lg">Trip Q&amp;A Thread</CardTitle>
            <Badge variant="outline">Grounded &amp; Read-Only</Badge>
          </div>
        </CardHeader>

        <CardContent className="flex flex-1 flex-col justify-between gap-4 pt-5">
          <div className="max-h-[440px] space-y-4 overflow-y-auto pr-1">
            {messages.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
                Ask any question about pacing, budget trade-offs, packing, or activity order for{" "}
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
                    {msg.role === "USER" ? "You" : "TravelMate AI Assistant"}
                  </p>
                  <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                </div>
              ))
            )}
          </div>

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
              placeholder="Ask about your itinerary, cheaper food options, packing list, or pacing..."
              rows={2}
              maxLength={600}
            />
            <div className="flex justify-end">
              <Button type="submit" disabled={sending || question.trim().length < 2}>
                {sending ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Thinking...
                  </>
                ) : (
                  <>
                    <Send className="h-4 w-4" />
                    Ask Assistant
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
