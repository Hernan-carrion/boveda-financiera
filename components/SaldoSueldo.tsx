import { formatMoneda } from "@/lib/utils";

/**
 * Saldo de la cuenta corriente del sueldo (contando hoy): positivo = te deben
 * (a tu favor), negativo = cobraste de más (en tu contra). Se ve igual en el
 * dashboard, el calendario y la Cuenta sueldo.
 */
export function textoSaldoSueldo(saldo: number): string {
  if (saldo > 0) return `A tu favor ${formatMoneda(saldo, "ARS")} (te deben)`;
  if (saldo < 0) return `En tu contra ${formatMoneda(-saldo, "ARS")} (cobraste de más)`;
  return "Al día: cobraste lo que correspondía";
}

export default function SaldoSueldo({ saldo, className = "" }: { saldo: number; className?: string }) {
  const color = saldo > 0 ? "text-emerald-300" : saldo < 0 ? "text-amber-300" : "text-zinc-300";
  return (
    <p className={className}>
      Saldo del sueldo: <span className={`font-medium tabular-nums ${color}`}>{textoSaldoSueldo(saldo)}</span>
    </p>
  );
}
