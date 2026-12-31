/* Shared signing service. All state/bytes/identity are resolved by the back end. */
function signingService(env) {
  const consentText = '我已閱讀本件契約主文及薪資附件，同意電子簽署，並確認本次手寫簽名適用於兩處乙方簽署欄。';
  const fail = message => { throw new Error(message); };
  function fields(p, keys) {
    if (!p || typeof p !== 'object' || Array.isArray(p) ||
      Object.keys(p).some(k => !keys.includes(k)) || keys.some(k => !(k in p))) fail('請求格式不正確');
  }
  function auth(p, allowCodePrompt = false) {
    if (typeof p.token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(p.token) ||
      typeof p.code !== 'string') fail('授權或驗證碼無效');
    const record = env.find(env.hash(p.token));
    if (!record || record.revoked || Date.parse(record.expiresAt) <= env.now()) fail('授權或驗證碼無效');
    if ((record.lockedUntil || 0) > env.now()) fail('驗證暫停，請稍後再試或聯絡公司');
    if (record.codeRequired === false) return record;
    if (allowCodePrompt && p.code === '') return null;
    if (!/^[A-Z0-9]{12}$/.test(p.code)) fail('授權或驗證碼無效');
    if (!env.equal(record.codeHash, env.hash(p.token + ':' + p.code))) {
      record.failures = (record.failures || 0) + 1;
      if (record.failures >= 5) { record.lockedUntil = env.now() + 15 * 60 * 1000; record.failures = 0; }
      env.save(record);
      fail('授權或驗證碼無效');
    }
    if (record.failures || record.lockedUntil) {
      record.failures = 0; record.lockedUntil = 0; env.save(record);
    }
    return record;
  }
  function source(record) {
    const bytes = env.read(record.source);
    if (!env.equal(env.hash(bytes), record.sourceHash)) fail('文件完整性驗證失敗，請聯絡公司');
    return bytes;
  }
  function signImage(value) {
    if (typeof value !== 'string' || value.length > 700000 || !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(value)) fail('簽名圖檔無效');
    const b = env.decode(value.split(',')[1]);
    if (b.length < 500 || b.length > 500000 || [137,80,78,71,13,10,26,10].some((n,i) => b[i] !== n)) fail('簽名圖檔無效');
    const width = b[16]*16777216+b[17]*65536+b[18]*256+b[19];
    const height = b[20]*16777216+b[21]*65536+b[22]*256+b[23];
    if (width !== 640 || height !== 200) fail('簽名尺寸不正確');
    return b;
  }
  function verifiedPut(r, name, bytes, type) {
    const file = env.putOnce(r.folder, r.id + '-' + name, bytes, type);
    if (!env.equal(env.hash(env.read(file)), env.hash(bytes))) fail('儲存讀回驗證失敗');
    return file;
  }
  function completed(r) {
    const receipt = r.receipt;
    const pdfBytes = env.read(receipt.pdf);
    if (!env.equal(env.hash(pdfBytes), receipt.outputHash) ||
        !env.equal(env.hash(env.read(receipt.audit)), receipt.auditHash)) fail('已簽文件讀回驗證失敗，請聯絡公司');
    return {state:'signed', receipt:{receiptId:receipt.receiptId, date:receipt.date, outputHash:receipt.outputHash, storage:receipt.storage, fileName:r.pending?.signedName||(r.id+'-signed.pdf'), pdf:env.encode(pdfBytes)}};
  }
  function load(p) {
    fields(p, ['token','code']);
    const r = auth(p, true);
    if (!r) return {state:'code-required'};
    if (r.receipt) return completed(r);
    const original = source(r);
    const pages = r.pages.map(page => {
      const bytes = env.read(page.file);
      if (!env.equal(env.hash(bytes), page.hash)) fail('預覽完整性驗證失敗');
      return env.encode(bytes);
    });
    return {state:'ready', year:r.year, version:r.version, name:r.name, sourceHash:r.sourceHash, pdf:env.encode(original), pages, consentText, slots:r.slots};
  }
  async function preview(p) {
    fields(p, ['token','code','sourceHash','consent','signature']);
    const r = auth(p);
    if (r.receipt) return completed(r);
    if (p.sourceHash !== r.sourceHash || p.consent !== true) fail('請重新閱讀及確認契約');
    const original = source(r);
    const image = signImage(p.signature);
    const imageHash = env.hash(image);
    if (r.pending?.submittedAt && r.pending.signatureHash !== imageHash) fail('上次送件尚待完成，請聯絡公司');
    if (!r.pending || (!r.pending.submittedAt && (r.pending.signatureHash !== imageHash || env.now() - Date.parse(r.pending.createdAt) > 20*60*1000))) {
      if ((r.previewCount || 0) >= 10) fail('預覽次數已達上限，請聯絡公司確認授權');
      const createdAt = new Date(env.now()).toISOString();
      const date = env.date(createdAt);
      const marked = await env.mark(original, image, r.slots, date);
      const outputHash = env.hash(marked);
      const stageName = 'preview-' + outputHash + '.pdf';
      const stage = verifiedPut(r, stageName, marked, 'application/pdf');
      r.pending = {stage, outputHash, signatureHash:imageHash, createdAt, date};
      r.previewCount = (r.previewCount || 0) + 1;
      env.save(r);
    }
    const bytes = env.read(r.pending.stage);
    if (!env.equal(env.hash(bytes), r.pending.outputHash)) fail('預覽完整性驗證失敗');
    return {state:'preview', date:r.pending.date, hash:r.pending.outputHash, signatureHash:imageHash, pdf:env.encode(bytes)};
  }
  function submit(p) {
    fields(p, ['token','code','sourceHash','previewHash','confirm']);
    const r = auth(p);
    if (p.sourceHash !== r.sourceHash || p.confirm !== true) fail('請確認預覽');
    if (r.receipt) {
      if (p.previewHash !== r.receipt.outputHash) fail('本契約已完成簽署');
      return completed(r);
    }
    source(r);
    const pending = r.pending;
    if (!pending || pending.outputHash !== p.previewHash) fail('預覽已失效，請重新預覽');
    if (!pending.submittedAt) {
      if (env.now()-Date.parse(pending.createdAt)>20*60*1000 || env.date(new Date(env.now()).toISOString())!==pending.date) fail('預覽已過期，請重新預覽');
      pending.submittedAt = new Date(env.now()).toISOString();
      if (env.signedName) pending.signedName = env.signedName(r);
      env.save(r);
    }
    const bytes = env.read(pending.stage);
    if (!env.equal(env.hash(bytes), pending.outputHash)) fail('預覽完整性驗證失敗');
    const pdf = pending.signedName
      ? env.putOnce(r.folder, pending.signedName, bytes, 'application/pdf')
      : verifiedPut(r, 'signed.pdf', bytes, 'application/pdf');
    if (!env.equal(env.hash(env.read(pdf)), pending.outputHash)) fail('簽署檔讀回驗證失敗');
    const evidence = {record:r.id, year:r.year, version:r.version, name:r.name, sourceHash:r.sourceHash,
      signedHash:pending.outputHash, signatureHash:pending.signatureHash, consentText, confirmedAt:pending.submittedAt,
      signedDate:pending.date, authorization:r.codeRequired === false?'unique-link':'unique-link + separate verification code', pdf, storage:env.storageKind};
    const auditBytes = env.utf8(JSON.stringify(evidence,null,2));
    const audit = verifiedPut(r, 'evidence.json', auditBytes, 'application/json');
    r.receipt = {receiptId:r.id, date:pending.date, outputHash:pending.outputHash, storage:env.storageKind, pdf, audit, auditHash:env.hash(auditBytes)};
    env.save(r);
    return completed(r);
  }
  return {load, preview, submit};
}
if (typeof module !== 'undefined') module.exports = signingService;
