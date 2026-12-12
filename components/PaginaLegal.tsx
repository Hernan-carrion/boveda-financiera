import type { ReactNode } from "react";
import Link from "next/link";
import { CONTACTO, VERSION_LEGAL } from "@/lib/legal";

export function PaginaLegal({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <article className="mx-auto flex max-w-2xl flex-col gap-4 text-sm leading-relaxed text-zinc-300">
      <h1 className="text-2xl font-semibold text-zinc-100">{titulo}</h1>
      <p className="text-xs text-subtle">Versión del {VERSION_LEGAL}</p>
      {children}
      <p className="border-t border-line pt-3">
        {CONTACTO ? <>Contacto: {CONTACTO}. </> : null}
        <Link href="/" className="underline underline-offset-4">
          Volver a la app
        </Link>
      </p>
    </article>
  );
}

export function Apartado({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-base font-semibold text-zinc-100">{titulo}</h2>
      {children}
    </section>
  );
}
