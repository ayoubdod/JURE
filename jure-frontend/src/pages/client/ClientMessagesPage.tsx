import Conversations from '@/pages/Conversations';

/**
 * Client portal messages — the same conversation view as the firm workspace,
 * filling the space under the portal header. New chats stay staff-driven.
 */
const ClientMessagesPage = () => {
  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-background">
      <Conversations />
    </div>
  );
};

export default ClientMessagesPage;
