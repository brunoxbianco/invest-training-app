export function formatCurrency(value: number, currency: string, language: string): string {
  const locale = language === 'pl' ? 'pl-PL' : 'en-US';
  return `${value.toLocaleString(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ${currency}`;
}

export function formatSignedCurrency(value: number, currency: string, language: string): string {
  const prefix = value > 0 ? '+' : '';
  return `${prefix}${formatCurrency(value, currency, language)}`;
}

export function formatQuantity(value: number, language: string): string {
  const locale = language === 'pl' ? 'pl-PL' : 'en-US';
  return value.toLocaleString(locale, { maximumFractionDigits: 8 });
}

export function formatPercent(value: number): string {
  const prefix = value > 0 ? '+' : '';
  return `${prefix}${value.toFixed(2)}%`;
}

export function formatDateTime(input: string | number, language: string): string {
  const locale = language === 'pl' ? 'pl-PL' : 'en-US';
  const date = typeof input === 'number' ? new Date(input) : new Date(input);
  return date.toLocaleString(locale, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}
