import type { Metadata, Viewport } from "next";
import { Geist_Mono, Inter } from "next/font/google";
import { Providers } from "./providers";
import "./globals.css";

// Sans-serif principal: Inter (mais legível e agradável). Liga `--font-sans`.
const inter = Inter({
  variable: "--font-sans",
  subsets: ["latin"],
  display: "swap",
  fallback: ["ui-sans-serif", "system-ui", "sans-serif"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Jolivan PRS",
  description: "Stack Next.js + shadcn/ui + Better Auth + Prisma",
};

// `cover` habilita `env(safe-area-inset-*)`, usado pela barra de abas do rodapé.
export const viewport: Viewport = {
  viewportFit: "cover",
};

/**
 * Oculta o selo "Powered by Netlify" que a hospedagem Netlify injeta no HTML.
 * Ele fica num iframe (o CSS da página não alcança o conteúdo) fixo sobre a
 * interface, abre um cartão ao clicar e não pode ser arrastado. O iframe é
 * achado sem depender de seletor: pelo `postMessage({ nlHud })` que ele envia
 * à página e, se for da mesma origem (srcdoc), pelo `#nl-badge` no conteúdo.
 * Nas outras hospedagens o selo não existe e o script não faz nada.
 */
const HIDE_NETLIFY_BADGE = `(function(){
  function hide(f){f.style.setProperty("display","none","important");}
  function isBadge(f){
    if(/nl-badge/.test(f.getAttribute("srcdoc")||""))return true;
    try{var d=f.contentDocument;return !!(d&&d.getElementById("nl-badge"));}catch(e){return false;}
  }
  function scan(){
    var fs=document.getElementsByTagName("iframe");
    for(var i=0;i<fs.length;i++)if(fs[i].style.display!=="none"&&isBadge(fs[i]))hide(fs[i]);
  }
  window.addEventListener("message",function(e){
    if(!e.data||typeof e.data!=="object"||!e.data.nlHud)return;
    var fs=document.getElementsByTagName("iframe");
    for(var i=0;i<fs.length;i++)if(fs[i].contentWindow===e.source)hide(fs[i]);
  });
  new MutationObserver(scan).observe(document.documentElement,{childList:true,subtree:true});
  window.addEventListener("load",scan);
})();`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="pt-br"
      suppressHydrationWarning
      className={`${inter.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <script dangerouslySetInnerHTML={{ __html: HIDE_NETLIFY_BADGE }} />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
