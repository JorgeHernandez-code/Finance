/**
 * Parámetros legales de nómina en Colombia, por año. Son datos públicos
 * (decretos), no datos personales. Para agregar un año nuevo basta con
 * añadir su fila; si un año no está, los cálculos lo marcan "por confirmar"
 * en vez de suponer un valor. Cada ingreso puede además sobrescribir el
 * auxilio con `transportAllowanceOverride`.
 */
export interface PayrollYearParameters {
  /** Auxilio de transporte mensual (COP). */
  transportAllowance: number;
  /** Norma que lo fija (para mostrarla al usuario). */
  source: string;
}

export const CO_PAYROLL_PARAMETERS: Readonly<Record<number, PayrollYearParameters>> = {
  2024: { transportAllowance: 162_000, source: 'Decreto 2293 de 2023' },
  2025: { transportAllowance: 200_000, source: 'Decreto 1573 de 2024' },
  2026: { transportAllowance: 249_095, source: 'Decreto 1470 de 2025' },
};

export function payrollParametersFor(year: number): PayrollYearParameters | null {
  return CO_PAYROLL_PARAMETERS[year] ?? null;
}

/** Fechas límite legales (mes y día). */
export const CO_PAYROLL_DEADLINES = {
  /** Prima del 1er semestre: a más tardar el 30 de junio. */
  primaFirstHalf: { month: 6, day: 30 },
  /** Prima del 2º semestre: a más tardar el 20 de diciembre. */
  primaSecondHalf: { month: 12, day: 20 },
  /** Intereses sobre cesantías: se pagan al trabajador a más tardar el 31 de enero. */
  severanceInterest: { month: 1, day: 31 },
  /** Cesantías: se consignan al fondo a más tardar el 14 de febrero. */
  severanceDeposit: { month: 2, day: 14 },
} as const;
