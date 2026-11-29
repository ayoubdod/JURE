import React from 'react';
import { MessageSquarePlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAppTranslation } from '@/i18n';
import useUserStore from '@/stores/userStore';
import { isPortalClient } from '@/utils/portalAuth';

const ConversationEmptyState: React.FC<{
  onNewChat?: () => void;
}> = ({ onNewChat }) => {
  const { t } = useAppTranslation();
  const portalClient = isPortalClient(useUserStore((s) => s.user));
  const title = portalClient ? t.clientPortal.messages.title : t.conversations.emptyTitle;
  const subtitle = portalClient ? t.clientPortal.messages.subtitle : t.conversations.emptySubtitle;

  return (
    <div className="flex h-full min-h-0 flex-1 items-center justify-center bg-slate-50/80 px-6 dark:bg-slate-950/40">
      <div className="max-w-sm text-center">
        <h2 className="text-[17px] font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          {title}
        </h2>
        <p className="mt-2 text-[13px] leading-relaxed text-slate-500 dark:text-slate-400">
          {subtitle}
        </p>
        {onNewChat ? (
          <Button type="button" onClick={onNewChat} className="mt-5 h-9 px-4 text-[13px]">
            <MessageSquarePlus className="h-4 w-4" />
            {t.conversations.newChat}
          </Button>
        ) : null}
      </div>
    </div>
  );
};

export default ConversationEmptyState;
