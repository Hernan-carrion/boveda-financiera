import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Space_Grotesk, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import ServiceWorkerRegister from "@/components/ServiceWorkerRegister";
import AppInit from "@/components/AppInit";
import NavBar from "@/components/NavBar";
import Link from "next/link";
import ToneScope from "@/components/ToneScope";
import PinGate from "@/components/PinGate";
import GuardiaUsuario from "@/components/GuardiaUsuario";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const spaceGrotesk = Space_Grotesk({
  variable: "--font-space-grotesk",
  subsets: ["latin"],
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
  display: "swap",
});

/**
 * En GitHub Pages de proyecto el sitio vive bajo /boveda-financiera. Next
 * prefija `basePath` en assets y <Link>, pero NO en `metadata.manifest` ni en
 * los <link rel="icon">, así que acá lo anteponemos a mano. En local
 * (sin la env) queda "" y todo resuelve contra la raíz.
 */
const BASE = process.env.NEXT_PUBLIC_BASE_PATH || "";

export const metadata: Metadata = {
  title: "Huella",
  description:
    "Gestión de finanzas personales 100% local: cuentas, tarjetas y préstamos, multimoneda y offline.",
  manifest: `${BASE}/manifest.json`,
  applicationName: "Huella",
  robots: { index: false, follow: false },
  referrer: "strict-origin-when-cross-origin",
  openGraph: {
    title: "Huella",
    description: "Tus finanzas y tu día, en un solo lugar.",
    images: [{ url: `https://hernan-carrion.github.io${BASE}/icon-512.png`, width: 512, height: 512 }],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Huella",
  },
  icons: {
    icon: [
      { url: `${BASE}/icon-192.png`, sizes: "192x192", type: "image/png" },
      { url: `${BASE}/icon-512.png`, sizes: "512x512", type: "image/png" },
    ],
    apple: {
      url: `${BASE}/apple-touch-icon.png`,
      sizes: "180x180",
      type: "image/png",
    },
  },
};

export const viewport: Viewport = {
  themeColor: "#09090b",
  width: "device-width",
  initialScale: 1,
};

/**
 * Limita adónde puede conectarse la página y qué puede cargar. Sólo en el build
 * publicado: en desarrollo Next necesita eval y websockets locales.
 */
const POLITICA_DE_CONTENIDO = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="es"
      className={`${geistSans.variable} ${geistMono.variable} ${spaceGrotesk.variable} ${jetbrainsMono.variable} h-full antialiased`}
    >
      <head>
        {process.env.NODE_ENV === "production" && (
          <meta httpEquiv="Content-Security-Policy" content={POLITICA_DE_CONTENIDO} />
        )}
      </head>
      <body className="min-h-full text-zinc-100">
        <GuardiaUsuario>
        <PinGate>
          <NavBar />
          <div className="flex min-h-dvh flex-col lg:pl-64">
            <main
              id="contenido"
              tabIndex={-1}
              className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 outline-none sm:px-6 lg:px-10 lg:py-10"
            >
              <ToneScope>{children}</ToneScope>
            </main>
            <footer className="border-t border-line px-4 py-4 text-center text-xs text-subtle">
              Huella ·{" "}
              <Link href="/legal/privacidad" className="underline underline-offset-4">
                Privacidad
              </Link>{" "}
              ·{" "}
              <Link href="/legal/terminos" className="underline underline-offset-4">
                Términos
              </Link>
            </footer>
          </div>
        </PinGate>
        <ServiceWorkerRegister />
        <AppInit />
        </GuardiaUsuario>
      </body>
    </html>
  );
}
