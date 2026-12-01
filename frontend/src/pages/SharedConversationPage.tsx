import React from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import { MessageBubble } from "@/components/MessageBubble";
import { apiFetch } from "@/lib/api";
import type { Conversation } from "@/types";

export const SharedConversationPage: React.FC = () => {
  const { token } = useParams();
  const { data, isLoading, isError } = useQuery<Conversation>({
    queryKey: ["shared-conv", token],
    queryFn: () => apiFetch<Conversation>(`/conversations/shared/${token}`),
    enabled: Boolean(token),
  });

  return (
    <div className="min-h-screen bg-bg-primary text-text-primary">
      <header className="border-b border-border-subtle px-6 py-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-violet-500 to-cyan-500 text-xs font-bold text-white">
            <Sparkles className="h-3.5 w-3.5" />
          </div>
          <span className="text-sm font-semibold">ROUTEX Shared Conversation</span>
        </div>
        <Link to="/" className="rounded-lg bg-white px-3 py-1.5 text-xs font-medium text-black">
          Open ROUTEX
        </Link>
      </header>
      <main className="mx-auto max-w-3xl p-6">
        {isLoading && <p className="text-sm text-text-secondary">Loading shared conversation...</p>}
        {isError && <p className="text-sm text-rose-400">Shared conversation not found.</p>}
        {data && (
          <div>
            <h1 className="mb-6 text-xl font-semibold">{data.title}</h1>
            {data.messages?.map((m) => (
              <MessageBubble
                key={m.id}
                message={m}
                showRoutingMetadata={true}
                availableModels={[]}
              />
            ))}
          </div>
        )}
      </main>
    </div>
  );
};

