export const quoteFileLimits = Object.freeze({
  count:10,
  fileBytes:5 * 1024 * 1024,
  totalBytes:15 * 1024 * 1024,
});

export function quoteHours(data, previous) {
  const read = key => Object.hasOwn(data, key) ? data[key] : previous?.[key];
  function number(value, label) {
    if (value == null || value === '') return null;
    const text = typeof value === 'string' ? value.trim() : '';
    if (typeof value === 'string' && !text) return null;
    if (typeof value !== 'number' && (!/^\d+(?:[.,]\d+)?$/.test(text) || text.length > 20)) {
      throw new Error('Revisá el campo ' + label + '.');
    }
    const result = typeof value === 'number' ? value : Number(text.replace(',', '.'));
    if (!Number.isFinite(result) || result < 0) throw new Error('Revisá el campo ' + label + '.');
    return result;
  }
  const technicians = number(read('quote_technicians'), 'cantidad de técnicos');
  const hoursPerTechnician = number(read('quote_hours_per_technician'), 'horas por técnico');
  if (technicians === null && hoursPerTechnician === null) {
    const cleared = previous?.quote_technicians != null && Object.hasOwn(data, 'quote_technicians') &&
      Object.hasOwn(data, 'quote_hours_per_technician');
    return [cleared ? null : number(read('quote_hours'), 'horas de mano de obra'), null, null];
  }
  if (!Number.isSafeInteger(technicians) || technicians < 1 || hoursPerTechnician === null) {
    throw new Error('Ingresá una cantidad entera de técnicos mayor a cero y las horas por técnico.');
  }
  const total = technicians * hoursPerTechnician;
  if (!Number.isFinite(total)) throw new Error('Revisá las horas totales.');
  return [total, technicians, hoursPerTechnician];
}

export function quoteFiles(input, existing, decode, categories = ['parts', 'attachment']) {
  if (!Array.isArray(input) || input.length + existing.length > quoteFileLimits.count) {
    throw new Error('Podés guardar hasta 10 archivos por solicitud.');
  }
  let total = existing.reduce((sum, file) => sum + file.size, 0);
  return input.map(file => {
    const name = typeof file?.name === 'string' ? file.name.trim() : '';
    if (!name || name.length > 180 || !name.isWellFormed() || /[\\/\p{Cc}]/u.test(name)) {
      throw new Error('Revisá el nombre del archivo.');
    }
    if (!categories.includes(file.category)) throw new Error('Seleccioná un tipo de adjunto válido.');
    const data = file.data;
    if (typeof data !== 'string' || !data || data.length > 4 * Math.ceil(quoteFileLimits.fileBytes / 3) ||
        data.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) {
      throw new Error('Usá archivos válidos de hasta 5 MB.');
    }
    const content = decode(data);
    const size = content.length;
    total += size;
    if (!size || size > quoteFileLimits.fileBytes || total > quoteFileLimits.totalBytes) {
      throw new Error('Podés adjuntar hasta 5 MB por archivo y 15 MB en total.');
    }
    let mime = 'application/octet-stream';
    if (file.category === 'parts') {
      if ([137,80,78,71,13,10,26,10].every((byte, i) => content[i] === byte)) mime = 'image/png';
      else if ([255,216,255].every((byte, i) => content[i] === byte)) mime = 'image/jpeg';
      else if ([82,73,70,70].every((byte, i) => content[i] === byte) &&
          [87,69,66,80].every((byte, i) => content[i + 8] === byte)) mime = 'image/webp';
      else throw new Error('Las fotos de repuestos deben ser PNG, JPEG o WebP.');
    }
    return {category:file.category, name, mime, size, content};
  });
}
