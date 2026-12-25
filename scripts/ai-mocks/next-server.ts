export function after(fn: any) { try { const r = typeof fn === "function" ? fn() : fn; if (r && r.catch) r.catch(() => {}); } catch {} }
