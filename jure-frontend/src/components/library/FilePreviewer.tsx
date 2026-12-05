import React, { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Download, ZoomIn, ZoomOut, RotateCcw, Archive, FileText, Image, Video, Radio, File } from 'lucide-react';
import { renderAsync } from 'docx-preview';
import { API_ORIGIN } from '@/config/api';
import { getFileType } from '@/utils/functions';
import { useAppTranslation } from '@/i18n';
import { resolveBackendUrl, useAuthenticatedObjectUrl } from '@/lib/authenticatedMedia';
import { extensionFromBytes, extensionFromContentType } from '@/lib/libraryMedia';
import { cn } from '@/lib/utils';

const IMAGE_TYPES = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'bmp'];
const VIDEO_TYPES = ['mp4', 'webm', 'ogg', 'mov'];
const AUDIO_TYPES = ['mp3', 'wav', 'ogg', 'm4a', 'aac'];
const PDF_TYPES = ['pdf'];
const DOCX_TYPES = ['docx'];

interface FilePreviewerProps {
  fileUrl: string;
  fileName: string;
  title?: string;
  className?: string;
  /** Resolve URL - if relative, prepend base URL */
  resolveUrl?: (url: string) => string;
}

/** Extension from a URL or path, ignoring query/hash and host dots (127.0.0.1). */
const getFileExtension = (fileName: string): string => {
  if (!fileName) return '';
  let path = fileName;
  try {
    if (/^https?:\/\//i.test(fileName)) {
      path = new URL(fileName).pathname;
    }
  } catch {
    /* keep path */
  }
  const clean = path.split('?')[0].split('#')[0];
  const base = clean.split('/').pop() || clean;
  const ext = base.includes('.') ? base.split('.').pop() : '';
  return (ext || '').toLowerCase();
};

const fileBasename = (fileName: string, fallback = 'document'): string => {
  const clean = fileName.split('?')[0].split('#')[0];
  const base = clean.split('/').pop();
  return base || fallback;
};

function fetchMedia(url: string) {
  return fetch(url, { credentials: 'include' });
}

const UnsupportedFallback: React.FC<{
  fileUrl: string;
  fileName: string;
  title?: string;
  onDownload: () => void;
  fileIcon: React.ReactNode;
  extension: string;
  className?: string;
}> = ({ fileUrl, fileName, title, onDownload, fileIcon, extension, className }) => {
  const { t } = useAppTranslation();
  const hub = t.library.hub;
  return (
  <div
    className={cn(
      'flex flex-col items-center justify-center min-h-[200px] gap-4 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 p-6',
      className
    )}
  >
    <div className="flex flex-col items-center gap-2">
      <div className="p-4 rounded-lg bg-slate-100 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
        {fileIcon}
      </div>
      <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
        {extension || hub.readerFile}
      </p>
      <p className="text-[13px] text-slate-600 dark:text-slate-300 text-center max-w-[200px] truncate">
        {title || fileName}
      </p>
    </div>
    <Button
      onClick={onDownload}
      className="h-9 text-[13px] border border-slate-200 dark:border-slate-700 focus:ring-2 focus:ring-slate-400 focus:ring-offset-0"
      variant="outline"
    >
      <Download size={14} className="me-2" />
      {hub.readerDownloadToView}
    </Button>
  </div>
  );
};

const getFileIconByType = (fileName: string) => {
  const type = getFileType(fileName);
  const iconClass = 'text-slate-500 w-10 h-10';
  switch (type) {
    case 'archive':
      return <Archive className={iconClass} />;
    case 'document':
      return <FileText className={iconClass} />;
    case 'image':
      return <Image className={iconClass} />;
    case 'video':
      return <Video className={iconClass} />;
    case 'audio':
      return <Radio className={iconClass} />;
    default:
      return <File className={iconClass} />;
  }
};

export const FilePreviewer: React.FC<FilePreviewerProps> = ({
  fileUrl,
  fileName,
  title,
  className,
  resolveUrl = (url) => {
    if (!url) return '';
    if (url.startsWith('blob:') || url.startsWith('data:')) return url;
    if (url.startsWith('http://') || url.startsWith('https://')) return url;
    if (url.startsWith('/api/') || url.startsWith('/api/v1/')) return resolveBackendUrl(url);
    if (url.startsWith('/media/') || url.startsWith('/')) {
      return `${API_ORIGIN}${url}`;
    }
    if (url.startsWith('media/')) return `${API_ORIGIN}/${url}`;
    return resolveBackendUrl(url);
  },
}) => {
  const { t } = useAppTranslation();
  const hub = t.library.hub;
  const resolvedUrl = resolveUrl(fileUrl);
  const objectMediaUrl = useAuthenticatedObjectUrl(resolvedUrl);
  const mediaSrc = objectMediaUrl || resolvedUrl;
  const explicitExt = getFileExtension(fileName || '') || getFileExtension(fileUrl || '');
  const [sniffedExt, setSniffedExt] = useState('');
  const [sniffedBlob, setSniffedBlob] = useState<Blob | null>(null);
  const [sniffing, setSniffing] = useState(false);
  const ext = explicitExt || sniffedExt;
  const [imageError, setImageError] = useState(false);
  const [pdfError, setPdfError] = useState(false);
  const [pdfSrc, setPdfSrc] = useState<string | null>(null);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [docxError, setDocxError] = useState(false);
  const [docxLoading, setDocxLoading] = useState(false);
  const docxContainerRef = useRef<HTMLDivElement>(null);

  // Image zoom state
  const [imageZoom, setImageZoom] = useState(1);

  const handleDownload = () => {
    const name = title || fileBasename(fileName || fileUrl) || 'download';
    void (async () => {
      const blob =
        sniffedBlob ||
        (await fetchMedia(resolvedUrl).then((res) => {
          if (!res.ok) throw new Error(`Failed to fetch (${res.status})`);
          return res.blob();
        }));
      const objectUrl = URL.createObjectURL(blob);
      const a = window.document.createElement('a');
      a.href = objectUrl;
      a.download = name;
      a.rel = 'noopener';
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
    })();
  };

  // Download routes have no extension (/documents/34/download/). Read the bytes once.
  useEffect(() => {
    setSniffedExt('');
    setSniffedBlob(null);
    if (explicitExt || !resolvedUrl) {
      setSniffing(false);
      return;
    }
    let cancelled = false;
    setSniffing(true);
    fetchMedia(resolvedUrl)
      .then(async (res) => {
        if (!res.ok) throw new Error(`Failed to fetch (${res.status})`);
        const buffer = await res.arrayBuffer();
        const detected =
          extensionFromContentType(res.headers.get('content-type')) || extensionFromBytes(buffer);
        if (cancelled) return;
        setSniffedExt(detected || 'bin');
        setSniffedBlob(new Blob([buffer], { type: res.headers.get('content-type') || '' }));
      })
      .catch(() => {
        if (!cancelled) setSniffedExt('bin');
      })
      .finally(() => {
        if (!cancelled) setSniffing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [explicitExt, resolvedUrl]);

  // PDF: fetch as blob so the iframe is same-origin (X-Frame-Options cannot blank it).
  useEffect(() => {
    if (!PDF_TYPES.includes(ext) || !resolvedUrl) return;
    let cancelled = false;
    let objectUrl: string | null = null;
    setPdfLoading(true);
    setPdfError(false);
    setPdfSrc(null);
    if (sniffedBlob) {
      objectUrl = URL.createObjectURL(new Blob([sniffedBlob], { type: 'application/pdf' }));
      setPdfSrc(objectUrl);
      setPdfLoading(false);
      return () => {
        if (objectUrl) URL.revokeObjectURL(objectUrl);
      };
    }
    fetchMedia(resolvedUrl)
      .then((res) => {
        if (!res.ok) throw new Error(`Failed to fetch PDF (${res.status})`);
        return res.blob();
      })
      .then((blob) => {
        if (cancelled) return;
        const typed =
          blob.type && blob.type.includes('pdf')
            ? blob
            : new Blob([blob], { type: 'application/pdf' });
        objectUrl = URL.createObjectURL(typed);
        setPdfSrc(objectUrl);
      })
      .catch(() => {
        if (!cancelled) setPdfError(true);
      })
      .finally(() => {
        if (!cancelled) setPdfLoading(false);
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [resolvedUrl, ext, sniffedBlob]);

  // DOCX: fetch and render
  useEffect(() => {
    if (!DOCX_TYPES.includes(ext) || docxError || !resolvedUrl) return;
    const container = docxContainerRef.current;
    if (!container) return;
    let cancelled = false;
    setDocxLoading(true);
    container.innerHTML = '';
    const source = sniffedBlob
      ? Promise.resolve(sniffedBlob.arrayBuffer())
      : fetchMedia(resolvedUrl).then((res) => {
          if (!res.ok) throw new Error('Failed to fetch');
          return res.arrayBuffer();
        });
    source
      .then((buffer) => {
        if (cancelled || !docxContainerRef.current) return;
        return renderAsync(buffer, docxContainerRef.current, undefined, { inWrapper: true });
      })
      .catch(() => {
        if (!cancelled) setDocxError(true);
      })
      .finally(() => {
        if (!cancelled) setDocxLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [resolvedUrl, ext, docxError, sniffedBlob]);

  // Reset zoom when file changes
  useEffect(() => {
    setImageZoom(1);
    setImageError(false);
    setDocxError(false);
  }, [resolvedUrl, fileName]);

  const fileIcon = getFileIconByType(fileName || ext);

  if (sniffing) {
    return (
      <div
        className={cn(
          'flex min-h-[200px] items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-[13px] text-slate-500 dark:border-slate-800 dark:bg-slate-900/50',
          className
        )}
      >
        {hub.readerOpening}
      </div>
    );
  }

  // Images: aspect-ratio-aware with zoom
  if (IMAGE_TYPES.includes(ext) && !imageError) {
    return (
      <div
        className={cn(
          'flex flex-col gap-2 rounded-md border border-slate-200 dark:border-slate-800 overflow-hidden bg-slate-50 dark:bg-slate-900/50',
          className
        )}
      >
        <div className="flex items-center justify-center min-h-[180px] p-4 overflow-auto bg-slate-100/50 dark:bg-slate-800/30 touch-pan-x touch-pan-y overscroll-contain">
          <img
            src={mediaSrc}
            alt={title || fileName}
            className="max-w-full object-contain transition-transform duration-200 touch-manipulation"
            style={{
              transform: `scale(${imageZoom})`,
              transformOrigin: 'center center',
            }}
            onError={() => setImageError(true)}
            draggable={false}
          />
        </div>
        <div className="flex items-center justify-center gap-2 py-2 px-3 border-t border-slate-200 dark:border-slate-800">
          <Button
            variant="ghost"
            size="sm"
            className="h-11 w-11 sm:h-7 sm:w-7 p-0"
            onClick={() => setImageZoom((z) => Math.max(0.5, z - 0.25))}
            disabled={imageZoom <= 0.5}
            aria-label={hub.readerZoomOut}
          >
            <ZoomOut size={14} />
          </Button>
          <span className="text-[11px] text-slate-500 min-w-[3rem] text-center">
            {Math.round(imageZoom * 100)}%
          </span>
          <Button
            variant="ghost"
            size="sm"
            className="h-11 w-11 sm:h-7 sm:w-7 p-0"
            onClick={() => setImageZoom((z) => Math.min(3, z + 0.25))}
            disabled={imageZoom >= 3}
            aria-label={hub.readerZoomIn}
          >
            <ZoomIn size={14} />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-11 sm:h-7 text-[11px] px-3"
            onClick={() => setImageZoom(1)}
            aria-label={hub.readerReset}
          >
            <RotateCcw size={12} className="me-1" />
            {hub.readerReset}
          </Button>
        </div>
      </div>
    );
  }

  // PDF: iframe (high-performance native viewer)
  if (PDF_TYPES.includes(ext)) {
    if (pdfError) {
      return (
        <UnsupportedFallback
          fileUrl={resolvedUrl}
          fileName={fileName}
          title={title}
          onDownload={handleDownload}
          fileIcon={fileIcon}
          extension="PDF"
          className={className}
        />
      );
    }
    return (
      <div
        className={cn(
          'rounded-md border border-slate-200 dark:border-slate-800 overflow-hidden bg-white dark:bg-slate-900',
          className
        )}
      >
        {pdfLoading && !pdfSrc ? (
          <div className="flex h-[min(70dvh,560px)] sm:h-[400px] items-center justify-center text-[13px] text-slate-500">
            {hub.readerOpening}
          </div>
        ) : (
          <iframe
            src={pdfSrc ? `${pdfSrc}#toolbar=1&navpanes=0&scrollbar=1` : `${resolvedUrl}#toolbar=1&navpanes=0&scrollbar=1`}
            className="w-full h-[min(70dvh,560px)] sm:h-[400px] border-0 touch-pan-x touch-pan-y"
            title={title || 'PDF'}
            onError={() => setPdfError(true)}
            style={{ WebkitOverflowScrolling: 'touch' }}
          />
        )}
        <div className="flex flex-wrap justify-end gap-2 p-2 border-t border-slate-200 dark:border-slate-800">
          <Button
            variant="outline"
            size="sm"
            className="h-11 sm:h-8 min-w-[44px] text-[13px]"
            onClick={() => window.open(resolvedUrl, '_blank')}
          >
            {hub.readerOpenTab}
          </Button>
          <Button variant="outline" size="sm" className="h-11 sm:h-8 min-w-[44px] text-[13px]" onClick={handleDownload}>
            <Download size={12} className="me-1" />
            {hub.download}
          </Button>
        </div>
      </div>
    );
  }

  // DOCX: rendered HTML
  if (DOCX_TYPES.includes(ext)) {
    if (docxError) {
      return (
        <UnsupportedFallback
          fileUrl={resolvedUrl}
          fileName={fileName}
          title={title}
          onDownload={handleDownload}
          fileIcon={fileIcon}
          extension="DOCX"
          className={className}
        />
      );
    }
    return (
      <div
        className={cn(
          'rounded-md border border-slate-200 dark:border-slate-800 overflow-auto bg-white dark:bg-slate-900 min-h-[200px] max-h-[400px]',
          className
        )}
      >
        {docxLoading && (
          <div className="flex items-center justify-center min-h-[200px] text-[13px] text-slate-500">
            {hub.readerLoading}
          </div>
        )}
        <div
          ref={docxContainerRef}
          className="docx-preview-container p-6 prose prose-slate dark:prose-invert max-w-none text-[13px] [&_.docx-wrapper]:bg-white [&_.docx-wrapper]:dark:bg-slate-900"
          style={{ visibility: docxLoading ? 'hidden' : 'visible', minHeight: 200 }}
        />
      </div>
    );
  }

  // Video
  if (VIDEO_TYPES.includes(ext)) {
    return (
      <div
        className={cn(
          'rounded-md border border-slate-200 dark:border-slate-800 overflow-hidden',
          className
        )}
      >
        <video controls className="w-full max-h-[400px]">
          <source src={mediaSrc} />
        </video>
      </div>
    );
  }

  // Audio
  if (AUDIO_TYPES.includes(ext)) {
    return (
      <div
        className={cn(
          'rounded-md border border-slate-200 dark:border-slate-800 overflow-hidden bg-slate-50 dark:bg-slate-900/50 p-4',
          className
        )}
      >
        <audio controls className="w-full">
          <source src={mediaSrc} />
        </audio>
      </div>
    );
  }

  // Image error fallback
  if (IMAGE_TYPES.includes(ext) && imageError) {
    return (
      <UnsupportedFallback
        fileUrl={resolvedUrl}
        fileName={fileName}
        title={title}
        onDownload={handleDownload}
        fileIcon={fileIcon}
        extension={ext}
        className={className}
      />
    );
  }

  // Unsupported file type
  return (
    <UnsupportedFallback
      fileUrl={resolvedUrl}
      fileName={fileName}
      title={title}
      onDownload={handleDownload}
      fileIcon={fileIcon}
      extension={ext || t.library.hub.readerFile}
      className={className}
    />
  );
};

export default FilePreviewer;
