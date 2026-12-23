import { useRef, useState, useEffect } from 'react';
import { FiMic, FiSquare } from 'react-icons/fi';
import api from '../axiosSetup';
import './assistant.css';

export function Rows({ rows, setRows }) {
  return rows.map((row, i) => (
    <fieldset key={i} className="ai-row">
      <legend>
        Item {i + 1}
        {row.uncertain ? ' · Check handwriting' : ''}
      </legend>
      {['name', 'quantity', 'rate', 'uom', 'hsn', 'discount'].map(
        (field, j) => (
          <label key={field}>
            {
              [
                'Description',
                'Quantity',
                'Unit rate',
                'Unit',
                'HSN',
                'Discount %',
              ][j]
            }
            <input
              value={row[field] ?? ''}
              type={[1, 2, 5].includes(j) ? 'number' : 'text'}
              step="any"
              onChange={(e) =>
                setRows(
                  rows.map((v, k) =>
                    k === i ? { ...v, [field]: e.target.value } : v,
                  ),
                )
              }
            />
          </label>
        ),
      )}
      <button
        type="button"
        onClick={() => setRows(rows.filter((_, k) => i !== k))}
      >
        Remove
      </button>
    </fieldset>
  ));
}
export const cleanRows = (rows) =>
  rows.map((r) => ({
    name: r.name?.trim() || '',
    quantity: Number(r.quantity),
    rate: r.rate == null || String(r.rate).trim() === '' ? NaN : Number(r.rate),
    discount: Number(r.discount || 0),
    uom: r.uom || 'NOS',
    hsn: r.hsn || '',
  }));
export const validRows = (rows) =>
  rows.length > 0 &&
  cleanRows(rows).every(
    (r) =>
      r.name &&
      r.quantity > 0 &&
      Number.isFinite(r.quantity) &&
      Number.isFinite(r.rate) &&
      r.rate >= 0 &&
      r.discount >= 0 &&
      r.discount <= 100,
  );
export function Scan({ onAdd }) {
  const [open, setOpen] = useState(false),
    [rows, setRows] = useState([]),
    [photo, setPhoto] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const cache = useRef(new Map());
  async function scan(file) {
    if (!file) return;
    setError('');
    setBusy(true);
    setPhoto('');
    setRows([]);
    try {
      if (file.size > 16000000) throw Error('Choose a photo under 16 MB.');
      const image = await createImageBitmap(file);
      const canvas = document.createElement('canvas'),
        scale = Math.min(1, 1700 / Math.max(image.width, image.height));
      canvas.width = image.width * scale;
      canvas.height = image.height * scale;
      canvas
        .getContext('2d')
        .drawImage(image, 0, 0, canvas.width, canvas.height);
      image.close();
      const url = canvas.toDataURL('image/jpeg', 0.8);
      setPhoto(url);
      if (url.length > 1450000)
        throw Error('Crop the photograph and try again.');
      let items = cache.current.get(url);
      if (!items) {
        const response = await api.post('/api/ai/scan-products', {
          data: url.split(',')[1],
          mime: 'image/jpeg',
        });
        items = response.data.items;
        if (cache.current.size >= 5)
          cache.current.delete(cache.current.keys().next().value);
        cache.current.set(url, items);
      }
      setRows(items);
    } catch (e) {
      setError(e.response?.data?.message || e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="ai-tools">
      <button type="button" onClick={() => setOpen(!open)}>
        {open ? 'Close scanner' : 'Scan products'}
      </button>
      {open && (
        <div className="ai-scan">
          <p>
            Photograph the rate, description and quantity columns. Headings
            override this order. Photos go to the configured cloud service.
          </p>
          {['Camera', 'Choose photo'].map((name, i) => (
            <label key={name} className="ai-file">
              {name}
              <input
                type="file"
                disabled={busy}
                accept="image/*"
                capture={i ? undefined : 'environment'}
                onChange={(e) => {
                  scan(e.target.files[0]);
                  e.target.value = '';
                }}
              />
            </label>
          ))}
          {busy && <p role="status">Reading products…</p>}
          {error && <p role="alert">{error}</p>}
          {photo && <img src={photo} alt="Check the original product list" />}
          <Rows rows={rows} setRows={setRows} />
          {photo && (
            <>
              <button type="button" onClick={() => setRows([...rows, {}])}>
                Add row
              </button>
              <button
                type="button"
                disabled={busy || !validRows(rows)}
                onClick={() => {
                  onAdd(cleanRows(rows));
                  setRows([]);
                  setPhoto('');
                  setOpen(false);
                }}
              >
                Append reviewed items
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

async function wav(blob) {
  const audio = new AudioContext();
  try {
    const decoded = await audio.decodeAudioData(await blob.arrayBuffer());
    const context = new OfflineAudioContext(
      1,
      Math.ceil(decoded.duration * 16000),
      16000,
    );
    const source = context.createBufferSource();
    source.buffer = decoded;
    source.connect(context.destination);
    source.start();
    const samples = (await context.startRendering()).getChannelData(0);
    const data = new DataView(new ArrayBuffer(44 + samples.length * 2));
    const tag = (i, s) =>
      [...s].forEach((c, j) => data.setUint8(i + j, c.charCodeAt(0)));
    tag(0, 'RIFF');
    tag(8, 'WAVEfmt ');
    tag(36, 'data');
    for (const [i, n] of [
      [4, data.byteLength - 8],
      [16, 16],
      [24, 16000],
      [28, 32000],
      [40, data.byteLength - 44],
    ])
      data.setUint32(i, n, true);
    for (const [i, n] of [
      [20, 1],
      [22, 1],
      [32, 2],
      [34, 16],
    ])
      data.setUint16(i, n, true);
    samples.forEach((n, i) =>
      data.setInt16(44 + i * 2, Math.max(-1, Math.min(1, n)) * 32767, true),
    );
    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(',')[1]);
      reader.onerror = reject;
      reader.readAsDataURL(new Blob([data.buffer]));
    });
  } finally {
    await audio.close();
  }
}
export function Voice({ provider, onText, disabled, compact }) {
  const recorder = useRef(),
    timer = useRef(),
    alive = useRef(true);
  const [state, setState] = useState(''),
    [error, setError] = useState('');
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      clearTimeout(timer.current);
      if (recorder.current) {
        recorder.current.onstop = null;
        recorder.current.stream.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);
  async function start() {
    if (state === 'Recording') {
      recorder.current.stop();
      return;
    }
    setError('');
    setState('Starting');
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!alive.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const rec = new MediaRecorder(stream),
        chunks = [];
      recorder.current = rec;
      rec.ondataavailable = (e) => chunks.push(e.data);
      rec.onstop = async () => {
        clearTimeout(timer.current);
        stream.getTracks().forEach((t) => t.stop());
        setState('Transcribing');
        try {
          const data = await wav(new Blob(chunks, { type: rec.mimeType }));
          if (!alive.current) return;
          const response = await api.post('/api/ai/transcribe', {
            mime: 'audio/wav',
            data,
            provider,
          });
          if (alive.current) onText(response.data.text);
        } catch {
          setError('Transcription unavailable. Type the prompt or try again.');
        } finally {
          setState('');
        }
      };
      rec.start();
      setState('Recording');
      timer.current = setTimeout(() => {
        if (rec.state === 'recording') rec.stop();
      }, 30000);
    } catch {
      stream?.getTracks().forEach((t) => t.stop());
      setError('Microphone unavailable. Check HTTPS and browser permissions.');
      setState('');
    }
  }
  return (
    <>
      <button
        type="button"
        disabled={(disabled || !!state) && state !== 'Recording'}
        onClick={start}
        aria-label={state === 'Recording' ? 'Stop recording' : state || 'Speak'}
        title={state === 'Recording' ? 'Stop recording' : state || 'Speak'}
      >
        {compact ? (
          state === 'Recording' ? (
            <FiSquare />
          ) : (
            <FiMic />
          )
        ) : state === 'Recording' ? (
          'Stop recording'
        ) : (
          state || 'Speak'
        )}
      </button>
      {error && <p role="alert">{error}</p>}
    </>
  );
}
