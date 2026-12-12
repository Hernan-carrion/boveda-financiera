import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex flex-col items-start gap-3 py-10">
      <h1 className="text-2xl font-semibold">Esa página no existe</h1>
      <p className="text-sm text-zinc-400">Puede que el enlace esté mal escrito o que la sección se haya movido.</p>
      <Link href="/" className="font-medium underline underline-offset-4">
        Volver al inicio
      </Link>
    </div>
  );
}
