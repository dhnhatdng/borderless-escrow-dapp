import { formatUnits, parseUnits } from 'viem';

/**
 * Formats a generic token amount based on its decimals.
 */
export function formatTokenAmount(value: bigint | undefined | null, decimals: number = 18, decimalsToShow: number = 4): string {
  if (value === undefined || value === null) return '0.00';
  
  const formatted = formatUnits(value, decimals);
  
  if (formatted.includes('.')) {
    const [integerPart, decimalPart] = formatted.split('.');
    const truncatedDecimal = decimalPart.slice(0, decimalsToShow).padEnd(2, '0');
    return `${integerPart}.${truncatedDecimal}`;
  }
  
  return `${formatted}.00`;
}

/**
 * Parses a generic token amount string based on its decimals.
 */
export function parseTokenAmount(value: string, decimals: number = 18): bigint {
  if (!value || isNaN(Number(value))) return 0n;
  
  const cleanValue = value.trim();
  try {
    return parseUnits(cleanValue, decimals);
  } catch (e) {
    console.error('Failed to parse token amount:', e);
    return 0n;
  }
}

/**
 * Formats a native USDC value (18 decimals) from BigInt to string.
 */
export function formatUSDC(value: bigint | undefined | null, decimalsToShow: number = 4): string {
  return formatTokenAmount(value, 18, decimalsToShow);
}

/**
 * Parses a string value representing USDC to a BigInt (18 decimals).
 */
export function parseUSDC(value: string): bigint {
  return parseTokenAmount(value, 18);
}
