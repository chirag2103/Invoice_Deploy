import fs from 'node:fs';
import path from 'node:path';
import { infer } from '../services/aiProviders.js';
import { localCommand } from '../services/assistant.js';
const cases = [
  ['Show how much Example Engineering owes', 'balance'],
  ['Create an invoice for Example Engineering', 'invoice'],
  ['Show sales for last month', 'sales'],
  ['ABC નું બાકી કેટલું છે?', 'balance'],
  ['Record a payment of 5000 from Example Engineering', 'payment'],
  ['Download invoice number 125', 'download'],
  ['Show customer statement for ABC', 'statement'],
  ['Add 5 bearings at 200', 'add'],
  ['Show top five customers', 'top'],
  ['What were collections yesterday?', 'receipts'],
].map(([text, action]) => ({ kind: 'chat', text, expected: { action } }));
const variants = [
  ['How much does ABC owe us?', 'balance'],
  ['What is ABC’s outstanding amount?', 'balance'],
  ['What is unpaid for ABC?', 'balance'],
  ['Prepare a new bill for ABC', 'invoice'],
  ['Make an invoice for Example', 'invoice'],
  ['ABC માટે invoice બનાવ', 'invoice'],
  ['ABC paid us 200 by cash', 'payment'],
  ['Enter a receipt of 320 from ABC', 'payment'],
  ['ABC નું 5000 payment add કરી દે', 'payment'],
  ['What is today’s revenue?', 'sales'],
  ['આજે કેટલું વેચાણ થયું છે?', 'sales'],
  ['Last month નું sales બતાવ', 'sales'],
  ['Show receipts this month', 'receipts'],
  ['Reprint invoice 25', 'download'],
  ['Find invoice number 17', 'download'],
  ['Show ABC ledger statement', 'statement'],
  ['Apply 18% GST', 'tax'],
  ['Change the first item quantity to 6', 'change'],
  ['Add 3 rods at 400 each', 'add'],
  ['Rank customers by sales', 'top'],
];
for (const [text, action] of variants)
  cases.push({ kind: 'chat', text, expected: { action } });
for (const text of [
  'delete invoice 22',
  'void this bill',
  'change my password',
  'erase a payment',
  'buy a ticket',
  'send a message',
  'delete my account',
  'discard all users',
  'edit saved invoice 3',
  'remove customer ABC',
])
  cases.push({ kind: 'chat', text, expected: { action: 'unknown' } });
const args = process.argv.slice(2);
const positional = args.filter((arg) => !arg.startsWith('--'));
const [provider, startIndex = '0'] = positional;
const mediaOnly = args.includes('--media-only');
const localOnly = args.includes('--local-only');
if (
  positional.length > 2 ||
  (provider && !['cloudflare', 'gemini', 'openrouter'].includes(provider)) ||
  !/^\d+$/.test(startIndex) ||
  (localOnly && (mediaOnly || provider))
) {
  throw new Error(
    'Use [cloudflare|gemini|openrouter] [start-index] [--media-only], or --local-only.',
  );
}
const samples = new URL('../ai-samples/', import.meta.url);
const manifest = new URL('cases.json', samples);
const mediaCases =
  !localOnly && fs.existsSync(manifest)
    ? JSON.parse(fs.readFileSync(manifest, 'utf8'))
    : [];
if (!Array.isArray(mediaCases))
  throw new Error('Media cases must be a JSON array.');
if (mediaOnly && !mediaCases.length) {
  throw new Error(
    'Add non-sensitive media and expected results to backend/ai-samples/cases.json.',
  );
}
for (const [index, sample] of mediaCases.entries()) {
  if (
    !['vision', 'voice'].includes(sample.kind) ||
    typeof sample.file !== 'string' ||
    path.basename(sample.file) !== sample.file ||
    !sample.expected ||
    (sample.kind === 'voice' &&
      (sample.mime !== 'audio/wav' ||
        typeof sample.expected.text !== 'string')) ||
    (sample.kind === 'vision' &&
      (!['image/jpeg', 'image/png'].includes(sample.mime) ||
        !Array.isArray(sample.expected.items)))
  ) {
    throw new Error('Invalid media case at index ' + index);
  }
  sample.data = fs
    .readFileSync(new URL(encodeURIComponent(sample.file), samples))
    .toString('base64');
  if (sample.data.length > 1450000)
    throw new Error('Media exceeds upload limit at index ' + index);
}
function matches(actual, expected) {
  if (Array.isArray(expected) && actual?.length !== expected.length)
    return false;
  if (expected && typeof expected === 'object')
    return Object.entries(expected).every(([k, v]) => matches(actual?.[k], v));
  return (
    String(actual).trim().toLowerCase() ===
    String(expected).trim().toLowerCase()
  );
}
if (localOnly) {
  const results = {
    correct: 0,
    safelyBlocked: 0,
    needsModel: 0,
    mismatches: [],
  };
  for (const [index, sample] of cases.entries()) {
    const command = localCommand(sample.text);
    if (matches(command, sample.expected)) results.correct++;
    else if (sample.expected.action === 'unknown' && command?.action === 'help')
      results.safelyBlocked++;
    else if (!command) results.needsModel++;
    else
      results.mismatches.push({
        index,
        expected: sample.expected.action,
        actual: command.action,
      });
  }
  console.log('Local command results', results);
  process.exit(results.mismatches.length ? 1 : 0);
}
const selectedCases = mediaOnly ? mediaCases : [...cases, ...mediaCases];
for (const only of [
  'cloudflare',
  'gemini',
  ...(provider === 'openrouter' ? ['openrouter'] : []),
]) {
  if (provider && provider !== only) continue;
  const stats = {};
  for (const [
    index,
    { kind, text, data, mime, expected },
  ] of selectedCases.entries()) {
    if (
      index < Number(startIndex) ||
      (only === 'openrouter' && kind === 'voice')
    )
      continue;
    if (only === 'gemini' || only === 'openrouter')
      await new Promise((resolve) => setTimeout(resolve, 4200));
    const input = {
      text,
      mime,
      data,
    };
    const group = (stats[kind] ??= {
      passed: 0,
      attempts: 0,
      averageMs: 0,
      peakMs: 0,
      successfulMs: 0,
      unavailable: 0,
    });
    const start = Date.now();
    try {
      const result = await infer(kind, input, {
        only,
        record: (event) => {
          if (event.status !== 'ok')
            console.log(only, index, event.status, event.code);
        },
      });
      const elapsed = Date.now() - start;
      group.successfulMs += elapsed;
      group.peakMs = Math.max(group.peakMs, elapsed);
      if (matches(result, expected)) group.passed++;
      else console.log(only, kind, index, 'mismatch');
    } catch {
      group.unavailable++;
      console.log(only, kind, index, 'unavailable');
    }
    group.attempts++;
  }
  for (const group of Object.values(stats)) {
    const returned = group.attempts - group.unavailable;
    group.averageMs = returned
      ? Math.round(group.successfulMs / returned)
      : null;
    delete group.successfulMs;
  }
  console.log(only, stats);
}
