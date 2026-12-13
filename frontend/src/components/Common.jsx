import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { MapPin, Clock, Share2, FlaskConical, Camera, Upload, X, Eye, EyeOff } from 'lucide-react';
import { fmtDay, placeholderImg, reportUrl, whatsappLink } from '../lib/util';
import CameraModal from './CameraModal';

const STATUS = {
  lost: 'bg-red-100 text-red-700',
  found: 'bg-green-100 text-green-700',
  reunited: 'bg-amber-100 text-amber-700',
};

export function StatusBadge({ kind, status }) {
  const key = status === 'reunited' ? 'reunited' : kind;
  return <span className={`badge ${STATUS[key]}`}>{key === 'reunited' ? 'Reunited' : kind === 'lost' ? 'Lost' : 'Found'}</span>;
}

export function PetCard({ kind, r, distance, layout = 'grid' }) {
  const date = kind === 'lost' ? r.last_seen : r.found_at;
  const title = kind === 'lost' ? r.pet_name || `Missing ${r.species}` : `Found ${r.breed || r.species}`;
  return (
    <Link to={`/pets/${kind}/${r.id}`} className={`card group flex overflow-hidden p-0 transition hover:-translate-y-1 ${layout === 'list' ? 'flex-row' : 'flex-col'}`}>
      <img src={r.photos?.[0] || placeholderImg} alt={title} loading="lazy" className={`object-cover transition group-hover:scale-105 ${layout === 'list' ? 'h-40 w-44' : 'h-52 w-full'}`} />
      <div className="flex-1 space-y-2 p-5">
        <div className="flex items-center gap-2">
          <StatusBadge kind={kind} status={r.status} />
          {r.is_demo && <span className="badge bg-sand text-cocoa-soft"><FlaskConical className="mr-1 inline h-3 w-3" />Demo</span>}
        </div>
        <h3 className="text-xl font-extrabold">{title}</h3>
        <p className="text-sm text-cocoa-soft">{[r.species, r.breed, r.color].filter(Boolean).join(' · ')}</p>
        <p className="flex items-center gap-1 text-sm"><MapPin className="h-4 w-4 text-nova" />{[r.locality, r.city].filter(Boolean).join(', ')}{distance != null && ` · ${distance.toFixed(1)} km`}</p>
        <p className="flex items-center gap-1 text-sm text-cocoa-soft"><Clock className="h-4 w-4" />{fmtDay(date)} · {r.report_code}</p>
      </div>
    </Link>
  );
}

export function ShareButton({ kind, r, label }) {
  const url = reportUrl(kind, r.id);
  const text = kind === 'lost'
    ? `🐾 MISSING ${r.species}${r.pet_name ? ` "${r.pet_name}"` : ''} – last seen ${r.locality || r.city}. Please help bring them home: ${url}`
    : `🐾 FOUND ${r.species} near ${r.locality || r.city}. Is this yours? ${url}`;
  return (
    <a href={whatsappLink(text)} target="_blank" rel="noreferrer" className="btn-ghost !bg-green-50 !text-green-700">
      <Share2 className="h-4 w-4" />{label || 'Share on WhatsApp'}
    </a>
  );
}

export function Section({ title, subtitle, children, action }) {
  return (
    <section className="mx-auto max-w-6xl px-4 py-12">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-3xl font-extrabold md:text-4xl">{title}</h2>
          {subtitle && <p className="mt-2 max-w-2xl text-cocoa-soft">{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Field({ label, children, hint }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-cocoa-soft">{hint}</span>}
    </label>
  );
}

function FileThumb({ file, onRemove }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    const url = URL.createObjectURL(file);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return (
    <div className="relative">
      {src && <img src={src} alt={file.name || 'Selected photo'} className="h-20 w-20 rounded-2xl object-cover" />}
      <button
        type="button"
        aria-label="Remove photo"
        onClick={onRemove}
        className="absolute -right-2 -top-2 grid h-6 w-6 place-items-center rounded-full bg-cocoa text-xs text-white hover:bg-red-600"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

export function PhotoInput({ files, setFiles, max = 5, required, label }) {
  const [camOpen, setCamOpen] = useState(false);
  const inputRef = useRef(null);
  const full = files.length >= max;

  const addFiles = (incoming) => {
    if (!incoming?.length) return;
    setFiles([...files, ...incoming].slice(0, max));
  };

  const pick = (e) => {
    addFiles(Array.from(e.target.files || []));
    e.target.value = '';
  };

  return (
    <div>
      <span className="label">{label || `Photos (up to ${max})`}{required && ' *'}</span>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={full}
          onClick={() => setCamOpen(true)}
          className="btn-primary !px-4 !py-2.5 text-sm"
        >
          <Camera className="h-4 w-4" /> Take Live Photo
        </button>
        <button
          type="button"
          disabled={full}
          onClick={() => inputRef.current?.click()}
          className="btn-ghost !px-4 !py-2.5 text-sm"
        >
          <Upload className="h-4 w-4" /> Upload Photo{max > 1 ? 's' : ''}
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          multiple={max > 1}
          onChange={pick}
          className="hidden"
        />
      </div>
      <p className="mt-1.5 text-xs text-cocoa-soft">
        {files.length}/{max} selected — click a live picture with your camera or upload from device.
      </p>
      {files.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-3">
          {files.map((f, i) => (
            <FileThumb key={`${f.name}-${f.size}-${i}`} file={f} onRemove={() => setFiles(files.filter((_, j) => j !== i))} />
          ))}
        </div>
      )}
      <CameraModal
        open={camOpen}
        onClose={() => setCamOpen(false)}
        onCapture={(file) => addFiles([file])}
        title="Click Live Pet Photo"
      />
    </div>
  );
}

export function PasswordInput({ className = '', ...props }) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <input
        {...props}
        type={visible ? 'text' : 'password'}
        className={`input pr-11 ${className}`.trim()}
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? 'Hide password' : 'Show password'}
        aria-pressed={visible}
        className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1 text-cocoa-soft transition hover:text-nova focus:outline-none focus:ring-2 focus:ring-nova/30"
      >
        {visible ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
      </button>
    </div>
  );
}

export const Empty = ({ children }) => <div className="card text-center text-cocoa-soft">{children}</div>;
export const Spinner = () => <div className="py-12 text-center text-cocoa-soft">Loading…</div>;
