'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useAppTranslation } from '@/i18n';
import {
  apiScheduleConsultation,
  type ScheduleConsultationPayload,
  type ScheduleConsultationResponse,
} from '@/services/consultations/api';

type AppointmentSeed = {
  consultationDate?: string;
  format?: string;
  durationMinutes?: number | null;
  address?: string;
  city?: string;
  phoneNumber?: string;
  videoLink?: string;
} | null;

type Props = {
  open: boolean;
  requestId: number;
  onOpenChange: (open: boolean) => void;
  onScheduled: (result: ScheduleConsultationResponse) => void;
  /** When true, submit label and copy reflect updating an existing appointment. */
  isUpdate?: boolean;
  initialAppointment?: AppointmentSeed;
};

function toDatetimeLocalValue(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function ScheduleConsultationDialog({
  open,
  requestId,
  onOpenChange,
  onScheduled,
  isUpdate = false,
  initialAppointment = null,
}: Props) {
  const { t, enumPretty } = useAppTranslation();
  const unified = t.cases.workspaces.consultation.unified;
  const fields = t.cases.modal.fields;
  const cw = t.cases.modal.consultationWorkflow;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [consultationDate, setConsultationDate] = useState('');
  const [consultationType, setConsultationType] =
    useState<ScheduleConsultationPayload['consultationType']>('REACTIVE');
  const [legalDomain, setLegalDomain] =
    useState<ScheduleConsultationPayload['legalDomain']>('OTHER');
  const [format, setFormat] = useState<ScheduleConsultationPayload['format']>('VIDEO');
  const [durationMinutes, setDurationMinutes] = useState('60');
  const [customLegalDomain, setCustomLegalDomain] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [videoLink, setVideoLink] = useState('');

  useEffect(() => {
    if (!open) return;
    setError(null);
    const seed = initialAppointment;
    setConsultationDate(toDatetimeLocalValue(seed?.consultationDate));
    const fmt = (seed?.format || 'VIDEO').toUpperCase();
    setFormat(
      fmt === 'IN_PERSON' || fmt === 'PHONE' || fmt === 'VIDEO' ? fmt : 'VIDEO',
    );
    setDurationMinutes(String(seed?.durationMinutes || 60));
    setAddress(seed?.address || '');
    setCity(seed?.city || '');
    setPhoneNumber(seed?.phoneNumber || '');
    setVideoLink(seed?.videoLink || '');
  }, [open, initialAppointment]);

  const submit = async () => {
    setBusy(true);
    setError(null);
    const payload: ScheduleConsultationPayload = {
      consultationDate: new Date(consultationDate).toISOString(),
      consultationType,
      legalDomain,
      format,
      durationMinutes: Number(durationMinutes) || 60,
      customLegalDomain: customLegalDomain.trim() || undefined,
      address: address.trim() || undefined,
      city: city.trim() || undefined,
      phoneNumber: phoneNumber.trim() || undefined,
      videoLink: videoLink.trim() || undefined,
    };
    try {
      const res = await apiScheduleConsultation(requestId, payload);
      onScheduled(res.data);
      onOpenChange(false);
    } catch (err: unknown) {
      const data = (err as { response?: { data?: unknown } })?.response?.data;
      const message =
        typeof data === 'string'
          ? data
          : data && typeof data === 'object'
            ? JSON.stringify(data)
            : t.clientPortal.errors.submitFailed;
      setError(message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {isUpdate ? unified.updateAppointment : unified.scheduleTitle}
          </DialogTitle>
          <DialogDescription>{unified.scheduleHint}</DialogDescription>
        </DialogHeader>

        <div className="grid gap-3 py-2">
          <div className="space-y-1.5">
            <Label htmlFor="consultationDate">{fields.consultationDateTime}</Label>
            <Input
              id="consultationDate"
              type="datetime-local"
              value={consultationDate}
              onChange={(e) => setConsultationDate(e.target.value)}
              required
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>{fields.consultationType}</Label>
              <Select
                value={consultationType}
                onValueChange={(v) =>
                  setConsultationType(v as ScheduleConsultationPayload['consultationType'])
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(['PREVENTIVE', 'REACTIVE'] as const).map((v) => (
                    <SelectItem key={v} value={v}>
                      {enumPretty(v) || v}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>{fields.legalDomain}</Label>
              <Select
                value={legalDomain}
                onValueChange={(v) =>
                  setLegalDomain(v as ScheduleConsultationPayload['legalDomain'])
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(['FAMILY', 'CRIMINAL', 'CORPORATE', 'LABOR', 'REAL_ESTATE', 'OTHER'] as const).map(
                    (v) => (
                      <SelectItem key={v} value={v}>
                        {enumPretty(v) || v}
                      </SelectItem>
                    ),
                  )}
                </SelectContent>
              </Select>
            </div>
          </div>
          {legalDomain === 'OTHER' ? (
            <div className="space-y-1.5">
              <Label htmlFor="customLegalDomain">{cw.customDomain}</Label>
              <Input
                id="customLegalDomain"
                value={customLegalDomain}
                onChange={(e) => setCustomLegalDomain(e.target.value)}
              />
            </div>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>{fields.format}</Label>
              <Select
                value={format}
                onValueChange={(v) => setFormat(v as ScheduleConsultationPayload['format'])}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(['IN_PERSON', 'PHONE', 'VIDEO'] as const).map((v) => (
                    <SelectItem key={v} value={v}>
                      {enumPretty(v) || v}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="durationMinutes">{fields.duration}</Label>
              <Input
                id="durationMinutes"
                type="number"
                min={1}
                max={1440}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(e.target.value)}
              />
            </div>
          </div>
          {format === 'IN_PERSON' ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="address">{cw.address}</Label>
                <Input id="address" value={address} onChange={(e) => setAddress(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="city">{cw.city}</Label>
                <Input id="city" value={city} onChange={(e) => setCity(e.target.value)} />
              </div>
            </div>
          ) : null}
          {format === 'PHONE' ? (
            <div className="space-y-1.5">
              <Label htmlFor="phoneNumber">{cw.clientPhone}</Label>
              <Input
                id="phoneNumber"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
              />
            </div>
          ) : null}
          {format === 'VIDEO' ? (
            <div className="space-y-1.5">
              <Label htmlFor="videoLink">{cw.videoLink}</Label>
              <Input
                id="videoLink"
                value={videoLink}
                onChange={(e) => setVideoLink(e.target.value)}
                placeholder="https://"
              />
            </div>
          ) : null}
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            {t.common.cancel}
          </Button>
          <Button
            type="button"
            className="bg-[#64499D] text-white hover:bg-[#4D3680]"
            disabled={busy || !consultationDate}
            onClick={() => void submit()}
          >
            {isUpdate ? unified.updateAppointment : unified.scheduleAppointment}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
