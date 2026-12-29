export const isoDay = (d: Date) => d.toISOString().slice(0, 10);
export const yearsAgo = (years: number, from = new Date()) => { const d = new Date(from); d.setUTCFullYear(d.getUTCFullYear() - years); return isoDay(d); };
export const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);
