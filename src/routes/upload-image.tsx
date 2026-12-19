import { createFileRoute } from '@tanstack/react-router';
import { useEffect, useState, type FormEvent } from 'react';
import { uploadPublicImage } from '../lib/depof.functions';

export const Route = createFileRoute('/upload-image')({
  head: () => ({ meta: [{ title: 'Subir imagen a Depof' }, { name: 'robots', content: 'noindex,nofollow' }] }),
  component: UploadImagePage,
});

const allowedTypes = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif', 'image/svg+xml'];
const maxBytes = 5 * 1024 * 1024;

function UploadImagePage() {
  const [spaceId, setSpaceId] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [altText, setAltText] = useState('Imagen');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<Awaited<ReturnType<typeof uploadPublicImage>>['result']>(null);

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('space_id') ?? '';
    setSpaceId(id);
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setResult(null);
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(spaceId)) {
      setError('El enlace no contiene un UUID de espacio válido.');
      return;
    }
    if (!file) { setError('Selecciona una imagen.'); return; }
    if (!allowedTypes.includes(file.type)) { setError('Formato no permitido. Usa PNG, JPG, WebP, GIF, AVIF o SVG.'); return; }
    if (file.size > maxBytes) { setError('La imagen supera el límite de 5 MB.'); return; }
    setBusy(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('No se pudo leer el archivo.'));
        reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('No se pudo leer el archivo.'));
        reader.readAsDataURL(file);
      });
      const imageBase64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
      const response = await uploadPublicImage({ data: { spaceId, fileName: file.name, mimeType: file.type as typeof allowedTypes[number], imageBase64, altText } });
      if (response.error || !response.result) throw new Error(response.error || 'No se pudo guardar la imagen.');
      setResult(response.result);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo subir la imagen.');
    } finally {
      setBusy(false);
    }
  }

  const field = 'mt-2 w-full rounded-md border bg-background px-3 py-2 text-sm text-foreground';
  return <main className="mx-auto flex min-h-screen w-full max-w-xl items-center justify-center bg-background p-4 text-foreground">
    <section className="w-full rounded-xl border bg-card p-5 shadow-sm sm:p-7">
      <p className="font-mono text-sm font-bold text-primary">DEPOF MCP</p>
      <h1 className="mt-2 text-2xl font-semibold">Subir una imagen</h1>
      <p className="mt-2 text-sm text-muted-foreground">Destino: espacio <span className="break-all font-mono">{spaceId || 'Validando enlace…'}</span></p>
      <div role="alert" className="mt-4 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">
        <strong>Advertencia: cargador público e inseguro.</strong> No verifica que seas dueño o colaborador. Cualquier persona con este enlace puede subir imágenes a este espacio.
      </div>
      <form onSubmit={submit} className="mt-5 space-y-4">
        <label className="block text-sm font-medium">Imagen (PNG, JPG, WebP, GIF, AVIF o SVG, máximo 5 MB)
          <input className={field} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif,image/svg+xml" onChange={e => setFile(e.target.files?.[0] ?? null)} />
        </label>
        <label className="block text-sm font-medium">Texto alternativo
          <input className={field} maxLength={300} value={altText} onChange={e => setAltText(e.target.value)} />
        </label>
        <button className="w-full rounded-md bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground disabled:opacity-50" disabled={busy || !spaceId}>
          {busy ? 'Subiendo…' : 'Subir imagen'}
        </button>
      </form>
      {error && <p role="alert" className="mt-4 rounded-md border border-destructive/40 p-3 text-sm text-destructive">{error}</p>}
      {result && <section aria-live="polite" className="mt-5 rounded-md border p-4">
        <h2 className="font-semibold">Imagen guardada</h2>
        <p className="mt-2 break-all text-sm">Ruta: <code>{result.path}</code></p>
        <p className="mt-1 break-all text-sm">URL: <code>{result.src}</code></p>
        <label className="mt-3 block text-xs font-semibold">HTML</label><pre className="mt-1 overflow-x-auto rounded bg-muted p-2 text-xs">{result.html_snippet}</pre>
        <label className="mt-3 block text-xs font-semibold">JSX</label><pre className="mt-1 overflow-x-auto rounded bg-muted p-2 text-xs">{result.jsx_snippet}</pre>
        <p className="mt-3 text-sm text-muted-foreground">Copia la ruta o vuelve a Claude y confirma que la subida terminó. El asistente podrá insertar la imagen donde le indiques.</p>
      </section>}
    </section>
  </main>;
}
