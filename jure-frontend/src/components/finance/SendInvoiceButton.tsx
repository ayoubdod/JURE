import React, { useState } from 'react';
import { Loader2, Send } from 'lucide-react';
import { isAxiosError } from 'axios';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';
import { localizeApiMessage, useAppTranslation } from '@/i18n';
import { sendInvoiceToClient } from '@/services/finance/api';

type Props = {
  invoiceId: number;
  status?: API.FinanceInvoiceStatus;
  alreadySent?: boolean;
  disabled?: boolean;
  size?: 'sm' | 'icon';
  onSent?: (result: { email_sent: boolean; shared_with_client: boolean }) => void;
};

export const SendInvoiceButton: React.FC<Props> = ({
  invoiceId,
  status,
  alreadySent = false,
  disabled = false,
  size = 'sm',
  onSent,
}) => {
  const { t } = useAppTranslation();
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  if (status === 'CANCELLED') return null;

  const label = alreadySent ? t.finance.resendToClient : t.finance.sendToClient;

  const send = async () => {
    setLoading(true);
    try {
      const res = await sendInvoiceToClient(invoiceId);
      toast({
        title: res.data.email_sent ? t.finance.toasts.invoiceSent : t.finance.toasts.invoiceSentEmailFailed,
        variant: res.data.email_sent ? 'default' : 'destructive',
      });
      onSent?.({
        email_sent: res.data.email_sent,
        shared_with_client: res.data.shared_with_client,
      });
    } catch (err) {
      let msg = t.finance.toasts.invoiceSendFailed;
      if (isAxiosError(err)) {
        const detail = (err.response?.data as { detail?: unknown } | undefined)?.detail;
        if (typeof detail === 'string') msg = localizeApiMessage(detail, msg);
      }
      toast({ title: t.common.error, description: msg, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };

  if (size === 'icon') {
    return (
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-8 w-8"
        title={label}
        disabled={disabled || loading}
        onClick={send}
      >
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
      </Button>
    );
  }

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="h-8 gap-1 text-xs"
      disabled={disabled || loading}
      onClick={send}
    >
      {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
      {label}
    </Button>
  );
};
