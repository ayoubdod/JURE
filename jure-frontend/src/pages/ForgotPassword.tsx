import React from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { apiResetPassword } from '@/services/auth/api';
import { useAppTranslation } from '@/i18n';
import AuthSplitShell from '@/components/landing/AuthSplitShell';

interface ForgotPasswordFormData {
  email: string;
}

const fieldClass =
  'h-11 rounded-xl border border-slate-200 bg-white px-3 text-[14px] shadow-none placeholder:text-slate-400 focus-visible:border-[#2949e8] focus-visible:ring-2 focus-visible:ring-[#2949e8]/25 dark:border-zinc-700 dark:bg-zinc-900 dark:text-slate-100';

const ForgotPassword = () => {
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ForgotPasswordFormData>();
  const { toast } = useToast();
  const navigate = useNavigate();
  const { t } = useAppTranslation();

  const onSubmit = async (data: ForgotPasswordFormData) => {
    try {
      await apiResetPassword(data);

      toast({
        title: t.auth.forgotEmailSentTitle,
        description: t.auth.forgotEmailSentDescription,
      });

      navigate('/signin');
    } catch {
      toast({
        title: t.common.error,
        description: t.auth.forgotSendErrorDescription,
        variant: 'destructive',
      });
    }
  };

  return (
    <AuthSplitShell
      title={t.auth.forgotTitle}
      eyebrow={t.auth.signInHeroEyebrow}
      heading={t.auth.signInHeroTitle}
      footer={t.auth.signInHeroFooter}
    >
      <h1 className="font-display text-[1.75rem] font-bold tracking-tight text-slate-900 dark:text-white">
        {t.auth.forgotTitle}
      </h1>
      <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">{t.auth.forgotSubtitle}</p>

      <form onSubmit={handleSubmit(onSubmit)} className="mt-8 space-y-4">
        <div>
          <Label htmlFor="email" className="text-[13px] font-semibold text-slate-800 dark:text-slate-200">
            {t.auth.emailLabel}
          </Label>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            placeholder={t.auth.emailPlaceholder}
            {...register('email', {
              required: t.validation.required,
              pattern: {
                value: /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i,
                message: t.validation.invalidEmail,
              },
            })}
            className={`${fieldClass} mt-1.5`}
          />
          {errors.email && <p className="mt-1 text-sm text-red-500">{errors.email.message}</p>}
        </div>

        <Button
          type="submit"
          disabled={isSubmitting}
          className="auth-hero-btn h-11 w-full rounded-xl text-[15px] font-semibold text-white"
        >
          {isSubmitting ? t.auth.forgotSending : t.auth.forgotSubmit}
        </Button>
      </form>

      <p className="mt-5 text-center text-sm text-slate-500">
        <Link
          to="/signin"
          className="inline-flex items-center gap-1.5 font-semibold text-[#2949e8] hover:underline dark:text-[#b968ff]"
        >
          <ArrowLeft className="h-3.5 w-3.5 rtl:rotate-180" />
          {t.auth.forgotBackToSignIn}
        </Link>
      </p>
    </AuthSplitShell>
  );
};

export default ForgotPassword;
