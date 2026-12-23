export async function imagePage(file) {
  const image = await createImageBitmap(file);
  try {
    const canvas = scaledCanvas(image.width, image.height);
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    return encode(canvas);
  } finally {
    image.close();
  }
}

function scaledCanvas(width, height) {
  const scale = Math.min(1, 2200 / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(width * scale));
  canvas.height = Math.max(1, Math.floor(height * scale));
  return canvas;
}

function encode(canvas) {
  for (const quality of [0.86, 0.7, 0.5]) {
    const data = canvas.toDataURL('image/jpeg', quality).split(',')[1];
    if (data && data.length <= 1450000) return { data, mime: 'image/jpeg' };
  }
  throw new Error(
    'This page is too detailed to upload. Try cropping or splitting the document.',
  );
}

export async function* attachmentPages(file) {
  if (file.size > 16 * 1024 * 1024)
    throw new Error('Choose a file under 16 MB.');
  if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') {
    yield await imagePage(file);
    return;
  }

  const { openPdf } = await import('./assistantPdfRenderer');
  const loading = openPdf(await file.arrayBuffer());
  try {
    const pdf = await loading.promise;
    if (pdf.numPages > 10)
      throw new Error('Split the PDF into files of 10 pages or fewer.');
    for (let index = 1; index <= pdf.numPages; index++) {
      const page = await pdf.getPage(index);
      const size = page.getViewport({ scale: 1 });
      const scale = 2200 / Math.max(size.width, size.height);
      const viewport = page.getViewport({ scale });
      const canvas = scaledCanvas(viewport.width, viewport.height);
      await page.render({ canvasContext: canvas.getContext('2d'), viewport })
        .promise;
      yield encode(canvas);
      page.cleanup();
    }
  } catch (error) {
    if (error.name === 'PasswordException')
      throw new Error('Use an unlocked copy of the PDF.');
    throw error;
  } finally {
    await loading.destroy();
  }
}

export function mergeImportPages(pages) {
  const result = { items: [], document: {}, conflicts: [] };
  for (const page of pages) {
    result.items.push(...page.items);
    for (const [field, value] of Object.entries(page.document || {})) {
      if (value == null || value === '') continue;
      const previous = result.document[field];
      if (field === 'shipTo') {
        for (const [key, detail] of Object.entries(value)) {
          if (!detail) continue;
          result.document.shipTo ||= {};
          if (
            result.document.shipTo[key] &&
            result.document.shipTo[key] !== detail
          )
            result.conflicts.push('shipping ' + key);
          else result.document.shipTo[key] = detail;
        }
      } else if (previous !== undefined && previous !== value) {
        result.conflicts.push(field);
      } else {
        result.document[field] = value;
      }
    }
  }
  return result;
}
