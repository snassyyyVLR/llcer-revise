"use client";

import { useAuth } from "@/contexts/auth";
import { ChatRoom } from "@/components/chat";
import { PageHeader } from "@/components/ui";

export default function ChatGlobalPage() {
  const { settings, isSuspended } = useAuth();
  const disabled = isSuspended || !settings.globalChatEnabled;

  return (
    <div className="mx-auto flex h-full max-w-4xl flex-col">
      <PageHeader title="Chat global" subtitle="Discussion commune à toute la plateforme" />
      <ChatRoom
        kind="global"
        disabled={disabled}
        disabledReason={!settings.globalChatEnabled ? "Chat global désactivé par l'administrateur." : isSuspended ? "Compte suspendu : lecture seule." : undefined}
        placeholder="Message à toute la classe…"
        className="h-[calc(100dvh-230px)] min-h-[400px]"
      />
    </div>
  );
}
