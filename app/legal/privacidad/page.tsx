import type { Metadata } from "next";
import { Apartado, PaginaLegal } from "@/components/PaginaLegal";
import { RESPONSABLE } from "@/lib/legal";

export const metadata: Metadata = { title: "Política de privacidad — Huella" };

export default function PrivacidadPage() {
  return (
    <PaginaLegal titulo="Política de privacidad">
      <Apartado titulo="Quién es responsable">
        <p>
          El responsable de tus datos es {RESPONSABLE}. Esta política explica qué datos trata Huella, para qué y qué
          podés hacer con ellos, según la Ley 25.326 de Protección de Datos Personales de la República Argentina.
        </p>
      </Apartado>
      <Apartado titulo="Qué datos se guardan">
        <ul className="list-disc pl-5">
          <li>Tu email y tu contraseña (la contraseña se guarda cifrada de forma irreversible).</li>
          <li>
            Lo que cargás: cuentas y saldos, movimientos, tarjetas y préstamos (nombres y montos, no números de
            tarjeta), presupuestos, metas, previsiones, tareas, notas, hábitos y recordatorios.
          </li>
          <li>Si activás los avisos, el identificador técnico que da tu navegador para mandarte notificaciones.</li>
        </ul>
        <p>No pedimos claves bancarias ni nos conectamos a tus bancos. No hay publicidad ni herramientas de seguimiento.</p>
      </Apartado>
      <Apartado titulo="Para qué se usan">
        <p>
          Sólo para prestar el servicio: mostrarte tu información, sincronizarla entre tus dispositivos y mandarte los
          avisos que actives. No se venden ni se ceden a terceros con fines comerciales.
        </p>
      </Apartado>
      <Apartado titulo="Dónde se guardan y quién los procesa">
        <p>
          Una copia queda en tu dispositivo y otra en la nube de Supabase (base de datos y acceso), cuyos servidores
          pueden estar fuera de la Argentina. La aplicación se publica en GitHub Pages, que puede registrar datos
          técnicos de la conexión. Las notificaciones viajan por el servicio de tu navegador (Google, Apple o Mozilla).
          Al crear tu cuenta consentís esta transferencia.
        </p>
        <p>
          Cada usuario sólo puede leer y modificar sus propios datos. La información no está cifrada de extremo a
          extremo: quien administra el servicio tiene acceso técnico a la base y sólo lo usa para mantenerlo o resolver
          un problema que le pidas.
        </p>
      </Apartado>
      <Apartado titulo="Cuánto tiempo y cómo borrarlos">
        <p>
          Se conservan mientras tengas la cuenta. Con «Eliminar mi cuenta y mis datos», en Configuración, se borran de
          la base y de ese dispositivo. Las copias de seguridad del proveedor pueden retenerlos un tiempo más antes de
          descartarse.
        </p>
      </Apartado>
      <Apartado titulo="Tus derechos">
        <p>
          Podés pedir acceso, rectificación, actualización o supresión de tus datos. El acceso es gratuito a intervalos
          no inferiores a seis meses, salvo interés legítimo, y se responde en 10 días corridos; la rectificación y la
          supresión, en 5 días hábiles. Además podés exportar tus datos desde Configuración → Backup.
        </p>
        <p>
          La AGENCIA DE ACCESO A LA INFORMACIÓN PÚBLICA, en su carácter de Órgano de Control de la Ley N° 25.326, tiene
          la atribución de atender las denuncias y reclamos que interpongan quienes resulten afectados en sus derechos
          por incumplimiento de las normas vigentes en materia de protección de datos personales.
        </p>
      </Apartado>
    </PaginaLegal>
  );
}
