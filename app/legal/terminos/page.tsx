import type { Metadata } from "next";
import Link from "next/link";
import { Apartado, PaginaLegal } from "@/components/PaginaLegal";
import { RESPONSABLE } from "@/lib/legal";

export const metadata: Metadata = { title: "Términos de uso — Huella" };

export default function TerminosPage() {
  return (
    <PaginaLegal titulo="Términos de uso">
      <Apartado titulo="El servicio">
        <p>
          Huella es una herramienta de organización personal y de finanzas ofrecida por {RESPONSABLE}. Sirve para
          registrar y proyectar la información que vos cargás.
        </p>
      </Apartado>
      <Apartado titulo="No es asesoramiento financiero">
        <p>
          Los saldos, proyecciones, avisos y cotizaciones son orientativos y pueden tener errores o estar
          desactualizados. No son asesoramiento financiero, contable, impositivo ni de inversión. Verificá los importes
          y las fechas en la fuente oficial antes de decidir o pagar.
        </p>
      </Apartado>
      <Apartado titulo="Tu cuenta">
        <p>
          Tenés que ser mayor de 18 años. Sos responsable de cuidar tu contraseña y de lo que se haga con tu cuenta. No
          se permite usar el servicio para fines ilícitos, intentar acceder a datos ajenos ni afectar su funcionamiento.
        </p>
      </Apartado>
      <Apartado titulo="Disponibilidad y copias">
        <p>
          El servicio se ofrece tal como está, sin garantía de funcionamiento continuo. Puede cambiar, interrumpirse o
          dejar de ofrecerse; en ese caso se avisará con anticipación razonable para que exportes tus datos. Guardá tus
          propias copias desde Configuración → Backup.
        </p>
      </Apartado>
      <Apartado titulo="Baja">
        <p>
          Podés dejar de usarlo y eliminar tu cuenta cuando quieras, desde Configuración. Se puede suspender una cuenta
          que incumpla estos términos.
        </p>
      </Apartado>
      <Apartado titulo="Ley aplicable">
        <p>
          Rigen las leyes de la República Argentina. Nada de lo anterior limita los derechos que te reconocen las normas
          de defensa del consumidor. Ver también la{" "}
          <Link href="/legal/privacidad" className="underline underline-offset-4">
            política de privacidad
          </Link>
          .
        </p>
      </Apartado>
    </PaginaLegal>
  );
}
