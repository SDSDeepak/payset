// Thin fetch wrapper: throws Error(message) with server error text.
async function request(method, url, body, isForm = false) {
  const opts = { method, headers: {} };
  if (body !== undefined) {
    if (isForm) opts.body = body;
    else { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  }
  const res = await fetch(url, opts);
  let data = null;
  try { data = await res.json(); } catch { /* non-json */ }
  if (!res.ok || (data && data.ok === false)) {
    const err = new Error((data && data.error) || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export const api = {
  dashboard: () => request('GET', '/api/dashboard'),
  upload: (file, bankId) => {
    const fd = new FormData();
    fd.append('file', file);
    if (bankId) fd.append('bankId', bankId);
    return request('POST', '/api/upload-statement', fd, true);
  },
  sampleBlob: async (bank) => {
    const res = await fetch(`/api/sample-statement?bank=${bank}`);
    if (!res.ok) throw new Error('Could not generate sample statement');
    const name = (res.headers.get('Content-Disposition') || '').match(/filename="(.+)"/)?.[1] || `${bank}.csv`;
    return new File([await res.blob()], name, { type: 'text/csv' });
  },
  aaInitiate: (body) => request('POST', '/api/aa/initiate', body),
  aaVerify: (body) => request('POST', '/api/aa/verify', body),
  aaSync: (id) => request('POST', `/api/aa/sync/${encodeURIComponent(id)}`),
  disconnect: (id) => request('DELETE', `/api/accounts/${encodeURIComponent(id)}`),
  parseSms: (sms) => request('POST', '/api/parse-sms', { sms }),
  addTxn: (body) => request('POST', '/api/transactions', body),
  updateTxn: (id, body) => request('PATCH', `/api/transactions/${id}`, body),
  deleteTxn: (id) => request('DELETE', `/api/transactions/${id}`),
  saveBudgets: (budgets) => request('PUT', '/api/budgets', { budgets }),
  reset: (mode) => request('POST', '/api/reset', { mode }),
};
